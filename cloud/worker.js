import { DurableObject } from 'cloudflare:workers'
import { Buffer } from 'node:buffer'
import { check, clean, uid, initSchema, scoped, get, put, rows, transaction } from '../backend/store.js'
import { routes, allowed, alertCors, rate, cleanup } from '../backend/api.js'
import { checkLegacyTab, connect, disconnect, handleEvent } from '../backend/events.js'
import { audience, invalidate } from '../backend/domain.js'
import { release, timerTick } from '../backend/bots.js'
import { seedCatalogue, refresh } from '../backend/catalog.js'
import { gate, privateHeaders } from './gate.js'

function workspaceRuntime(ctx, env) {
  const sql = ctx.storage.sql
  return {
    db: {
      exec: (query) => sql.exec(query),
      prepare: (query) => ({
        get: (...args) => sql.exec(query, ...args).toArray()[0],
        all: (...args) => sql.exec(query, ...args).toArray(),
        run: (...args) => sql.exec(query, ...args).rowsWritten,
      }),
    },
    transaction: (fn) => ctx.storage.transactionSync(fn),
    background: (promise) => ctx.waitUntil(promise),
    online: new Map(),
    calls: new Map(),
    limiter: new Map(),
    env,
  }
}
function httpError(error, headers) {
  if (!error.status)
    console.error(
      JSON.stringify({
        event: 'request-failed',
        name: error.name,
        message: error.message,
        at: error.stack?.split('\n')[1],
      }),
    )
  return Response.json(
    { error: error.status ? error.message : 'Unable to complete this request.' },
    { status: error.status || 500, headers },
  )
}
async function limited(request, limit) {
  check(Number(request.headers.get('content-length') || 0) <= limit, 'File too large.', 413)
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks = []
  let count = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      count += value.length
      check(count <= limit, 'File too large.', 413)
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  return Buffer.concat(chunks)
}
function makeRoutes(site, env) {
  const handlers = {}
  const app = {
    get: (path, fn) => (handlers['GET' + path] = fn),
    post: (path, fn) => (handlers['POST' + path] = fn),
  }
  const sendReset =
    env.MAIL_TOKEN && env.MAIL_FROM
      ? async (to, url) => {
          const result = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + env.MAIL_TOKEN, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: env.MAIL_FROM,
              to: [to],
              subject: 'Reset your linkingup password',
              text: 'Your password reset link expires in 30 minutes. ' + url,
            }),
          })
          check(result.ok)
        }
      : null
  return { ...routes(app, { site, sendReset }), handlers }
}
function responseWriter(responseHeaders) {
  const headers = new Headers(responseHeaders)
  const cookie = (name, value, options = {}) => {
    const s =
      name +
      '=' +
      value +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      Math.floor((options.maxAge || 0) / 1000)
    headers.append('Set-Cookie', s + (name.startsWith('__Host-') ? '; Secure' : ''))
  }
  return {
    cookie,
    clearCookie: (name) => cookie(name, ''),
    json(data) {
      this.result = Response.json(data, { headers })
    },
  }
}
async function handleUpload(request, user, sql) {
  check(!user.guest, 'Sign up to upload files.', 403)
  rate('upload' + user.id, 12)
  const bytes = await limited(request, 16 * 1024 ** 2 + 2048)
  const form = await new Response(bytes, {
    headers: { 'Content-Type': request.headers.get('content-type') },
  }).formData()
  const f = form.get('file'),
    type = f?.type?.split(';')[0]
  check(
    f?.size && f.size <= 16 * 1024 ** 2 && Array.isArray(allowed[type]),
    'Unsupported file type or size.',
    400,
  )
  const buffer = Buffer.from(await f.arrayBuffer())
  check(
    allowed[type].some((prefix) => buffer.subarray(0, 10).toString('hex').startsWith(prefix)),
    'Invalid file format.',
    400,
  )
  const id = uid(),
    name = clean(f.name, 100)
  transaction(() => {
    const total = sql
      .exec("SELECT coalesce(sum(body->>'size'),0) AS bytes FROM files WHERE body->>'user'=?", user.id)
      .one()
    check(
      total.bytes + buffer.length <= 128 * 1024 ** 2,
      'Remove an older attachment before uploading more files.',
      413,
    )
    put('files', { id, type, user: user.id, name, at: Date.now(), size: buffer.length })
    for (let i = 0; i < buffer.length; i += 512 * 1024)
      sql.exec('INSERT INTO chunks VALUES (?,?,?)', id, i, buffer.subarray(i, i + 512 * 1024))
  })
  return Response.json({ id, type, name }, { headers: privateHeaders })
}
function download(id, user, sql) {
  const f = get('files', id)
  check(f && (f.public || f.user === user.id || (f.room && audience(get('rooms', f.room)).includes(user.id))))
  const headers = new Headers(privateHeaders)
  headers.set('Content-Type', f.type)
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
  if (!/^(image|video|audio)\//.test(f.type))
    headers.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(f.name))
  const cursor = sql.exec('SELECT data FROM chunks WHERE id=? ORDER BY offset', f.path || f.id)
  const chunks = cursor.toArray()
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (!chunks.length) return controller.close()
        controller.enqueue(new Uint8Array(chunks.shift().data))
      },
    }),
    { headers },
  )
}
// The public workspace and the private test database have separate account and membership boundaries.
// Socket attachments allow presence and call membership to survive hibernation.
export class Workspace extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.rt = workspaceRuntime(ctx, env)
    scoped(this.rt, () => {
      initSchema()
      ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS chunks(id TEXT,offset INTEGER,data BLOB,PRIMARY KEY(id,offset))',
      )
      if (!get('meta', 'initialized')) {
        seedCatalogue()
        put('meta', { id: 'initialized', at: Date.now(), cohort: env.COHORT })
      }
      const legacy = []
      for (const ws of ctx.getWebSockets()) {
        const info = ws.deserializeAttachment()
        if (!info || info.until <= Date.now() || !get('sessions', info.session)) {
          ws.close(4001)
          continue
        }
        Object.assign(ws, info)
        ws.persist = () => this.saveSocket(ws)
        connect(ws, true)
        if (!info.checkedAlerts) legacy.push(ws)
      }
      // Restore every call first, so that ringing tabs are left alone too.
      for (const ws of legacy) checkLegacyTab(ws)
    })
  }
  async sync() {
    try {
      await refresh(release)
      invalidate([...this.rt.online.keys()])
    } catch (e) {
      console.warn(JSON.stringify({ event: 'sync-retry', error: e.message }))
    }
  }
  async alarm() {
    return scoped(this.rt, async () => {
      // Retired preview workspaces keep their data but stop processing scheduled work.
      if ((get('meta', 'initialized')?.cohort || 'azza-private-test') !== this.env.COHORT) return
      try {
        const now = Date.now()
        if ((get('meta', 'catalogue')?.at || 0) < now - 290000) await this.sync()
        transaction(timerTick)
        if ((get('meta', 'cleanup')?.at || 0) < now - 3600000) {
          cleanup()
          for (const f of rows('files'))
            if (!f.public && !f.room && f.at < now - 86400000)
              this.ctx.storage.sql.exec('DELETE FROM files WHERE id=?', f.id)
          this.ctx.storage.sql.exec(
            "DELETE FROM chunks WHERE id NOT IN (SELECT COALESCE(body->>'path',id) FROM files)",
          )
          put('meta', { id: 'cleanup', at: now })
        }
        for (const ws of this.ctx.getWebSockets())
          if (ws.until < now || !get('sessions', ws.session)) ws.close(4001)
      } finally {
        await this.ctx.storage.setAlarm(Date.now() + 60000)
      }
    })
  }
  saveSocket(ws) {
    const { user, room, callId, hidden, streaming, session, until, checkedAlerts } = ws
    ws.serializeAttachment({ user, room, callId, hidden, streaming, session, until, checkedAlerts })
  }
  webSocketMessage(ws, raw) {
    return scoped(this.rt, () => {
      if (typeof raw !== 'string' || ws.until <= Date.now() || !get('sessions', ws.session))
        return ws.close(4001)
      handleEvent(ws, raw, get('users', ws.user))
      this.saveSocket(ws)
    })
  }
  webSocketClose(ws) {
    return scoped(this.rt, () => {
      delete ws.persist
      disconnect(ws)
    })
  }
  webSocketError(ws) {
    return this.webSocketClose(ws)
  }
  async fetch(request) {
    return scoped(this.rt, () => {
      const url = new URL(request.url)
      if (
        url.pathname !== '/live' ||
        request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        request.headers.get('Origin') !== url.origin
      )
        return new Response(null, { status: 403 })
      const { session, authorise } = makeRoutes(url.origin, this.env)
      const req = { headers: Object.fromEntries(request.headers) },
        user = authorise(req)
      if (!user) return new Response(null, { status: 401 })
      const [client, ws] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(ws)
      ws.user = user.id
      ws.checkedAlerts = true
      ws.session = session(req)
      ws.until = Math.min(Number(request.headers.get('X-Access-Expiry')), get('sessions', ws.session).until)
      ws.persist = () => this.saveSocket(ws)
      this.saveSocket(ws)
      connect(ws)
      return new Response(null, { status: 101, webSocket: client })
    })
  }
  async handle(request, owner) {
    return scoped(this.rt, async () => {
      let responseHeaders = privateHeaders
      try {
        const url = new URL(request.url),
          path = url.pathname,
          method = request.method,
          headers = Object.fromEntries(request.headers)
        const cors = this.env.ACCESS === 'public' && alertCors(method, path, headers)
        if (cors) {
          responseHeaders = { ...privateHeaders, ...cors }
          if (method === 'OPTIONS') return new Response(null, { status: 204, headers: responseHeaders })
        }
        const { authorise, handlers } = makeRoutes(url.origin, this.env)
        const req = {
          headers,
          azzaAlerts: !!cors,
          body: {},
          ip: headers['cf-connecting-ip'] || 'test',
          siteOwner: owner,
          params: {},
          query: Object.fromEntries(url.searchParams),
        }
        const res = responseWriter(responseHeaders)
        if (method === 'POST') {
          check(!headers.origin || headers.origin === url.origin || cors)
          check(headers['x-linkingup'] === '1' || path.startsWith('/hooks/'))
          if (path !== '/api/file') {
            const bytes = await limited(request, 150000)
            try {
              if (bytes.length) req.body = JSON.parse(bytes.toString('utf8'))
            } catch {
              check(false, 'Invalid JSON', 400)
            }
          }
        }
        if (path !== '/api/auth' && !path.startsWith('/hooks/')) {
          req.user = authorise(req)
          check(req.user, 'Please sign in.', 401)
        }
        if (method === 'POST' && path === '/api/file')
          return await handleUpload(request, req.user, this.ctx.storage.sql)
        if (method === 'GET' && path.startsWith('/files/'))
          return download(path.slice(7), req.user, this.ctx.storage.sql)
        let route = path
        if (path.startsWith('/api/messages/')) {
          req.params.id = path.slice(14)
          route = '/api/messages/:id'
        }
        if (path.startsWith('/api/do/')) {
          req.params.op = path.slice(8)
          route = '/api/do/:op'
        }
        const handler = handlers[method + route]
        check(handler, 'Not found', 404)
        await handler(req, res)
        if (path === '/api/auth' && !(await this.ctx.storage.getAlarm())) {
          await this.ctx.storage.setAlarm(Date.now() + 60000)
          this.ctx.waitUntil(this.sync())
        }
        return res.result
      } catch (e) {
        return httpError(e, responseHeaders)
      }
    })
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const access = await gate(request, env)
    if (access instanceof Response) return access
    const path = url.pathname
    if (path === '/live' || /^\/(api|files|hooks)\//.test(path)) {
      const workspace = env.WORKSPACES.getByName(env.COHORT)
      if (path === '/live') {
        const forwarded = new Request(request)
        forwarded.headers.set('X-Access-Expiry', String(access.until))
        return workspace.fetch(forwarded)
      }
      return workspace.handle(request, access.role === 'owner')
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
    const embedded = access.role === 'public' && path === '/embed'
    if (path === '/' || path === '/owner' || embedded) url.pathname = '/index.html'
    const asset = await env.ASSETS.fetch(new Request(url, request))
    const headers = new Headers(asset.headers)
    for (const [name, value] of Object.entries(privateHeaders)) headers.set(name, value)
    if (embedded) {
      // The Azza Games launcher is the only supported parent. Other routes keep their frame ban.
      headers.delete('X-Frame-Options')
      headers.set('Cross-Origin-Resource-Policy', 'same-site')
      headers.set(
        'Content-Security-Policy',
        privateHeaders['Content-Security-Policy'].replace(
          "frame-ancestors 'none'",
          'frame-ancestors https://azzagames.com',
        ),
      )
    } else if (access.role === 'public' && path !== '/owner') {
      headers.delete('X-Robots-Tag')
      if (path.startsWith('/art/') || path === '/inter.woff2')
        headers.set('Cache-Control', 'public, max-age=86400')
    }
    return new Response(asset.body, { status: asset.status, headers })
  },
}
