import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { once } from 'node:events'
const live = process.argv.includes('--deployed')
const base = live ? 'https://linkingup.azzagames.com' : 'http://127.0.0.1:8792'
const azza = 'https://azzagames.com'
const keys = live ? {} : parseEnv(readFileSync('.dev.vars', 'utf8'))
let lookup
// A newly-created hostname can briefly have a stale negative result on the development Mac.
if (live && process.argv.includes('--fresh-dns')) {
  const { Agent, setGlobalDispatcher } = await import('undici')
  const answers = await (
    await fetch('https://cloudflare-dns.com/dns-query?name=linkingup.azzagames.com&type=A', {
      headers: { accept: 'application/dns-json' },
    })
  ).json()
  const address = answers.Answer.find((a) => a.type === 1).data
  lookup = (hostname, opts, cb) => {
    assert.equal(hostname, 'linkingup.azzagames.com')
    return opts.all ? cb(null, [{ address, family: 4 }]) : cb(null, address, 4)
  }
  setGlobalDispatcher(new Agent({ connect: { lookup } }))
}
const make = async () => {
  let cookie = ''
  async function req(path, body, expect = 200, origin = base) {
    const headers = { Cookie: cookie, Origin: origin, 'X-Linkingup': '1' }
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: !body || body instanceof FormData ? body : JSON.stringify(body),
    })
    if (r.status !== expect)
      throw new Error(path + ' status ' + r.status + ' ' + (await r.text()).slice(0, 160))
    if (origin === azza) {
      assert.equal(r.headers.get('access-control-allow-origin'), azza)
      assert.equal(r.headers.get('access-control-allow-credentials'), 'true')
    } else assert.equal(r.headers.get('access-control-allow-origin'), null)
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    if (r.headers.get('content-type').includes('application/json')) return r.json()
    return r.text()
  }
  async function ws() {
    const sock = new WebSocket(base.replace(/^http/, 'ws') + '/live', {
      lookup,
      headers: { cookie, Origin: base },
    })
    await once(sock, 'open')
    return sock
  }
  return { req, ws }
}

for (const path of ['/', '/embed', '/owner', '/main.js', '/api/state', '/files/test', '/live']) {
  const r = await fetch(base + path)
  assert.equal(
    r.status,
    path === '/live' ? 403 : path.startsWith('/api/') || path.startsWith('/files/') ? 401 : 200,
    path,
  )
  if (['/', '/embed', '/owner'].includes(path)) {
    assert.match(await r.text(), /main\.js/)
    const ancestors = r.headers.get('content-security-policy')?.match(/frame-ancestors ([^;]+)/)?.[1]
    assert.equal(ancestors, path === '/embed' ? 'https://azzagames.com' : "'none'")
    assert.equal(r.headers.get('x-frame-options'), path === '/embed' ? null : 'DENY')
  }
}
console.log('Public website loads, account data and files require a session')
const preflight = (path, origin = azza, method = 'POST') =>
  fetch(base + path, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': method,
      'Access-Control-Request-Headers': 'content-type,x-linkingup',
    },
  })
for (const path of ['/api/pending-alerts', '/api/decline']) {
  const response = await preflight(path)
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), azza)
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST')
  assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type, X-Linkingup')
  assert.match(response.headers.get('vary'), /origin/i)
  if (live) continue
  const badOrigin = 'https://azzagames.com.example.test'
  assert.equal((await preflight(path, badOrigin)).headers.get('access-control-allow-origin'), null)
  assert.equal((await preflight(path, azza, 'GET')).headers.get('access-control-allow-origin'), null)
  const anonymous = await make()
  await anonymous.req(path, {}, 401, azza)
  await anonymous.req(path, {}, 403, badOrigin)
  const noHeader = await fetch(base + path, { method: 'POST', headers: { Origin: azza }, body: '{}' })
  assert.equal(noHeader.status, 403)
}
console.log('Azza Games notification preflight passed')
const { req, ws } = await make()
assert.match(await req('/'), /main.js/)
await req('/api/auth', { op: 'guest', zone: 'Australia/Brisbane' })
const data = await req('/api/state')
assert.ok(data.me.guest)
const id = data.rooms.find((r) => r.kind === 'group').id
assert.ok((await req('/api/messages/' + id)).length >= 6)
const sock = await ws()
console.log('Guest preview opened, loaded ' + data.games.length + ' games and connected WebSocket')
sock.terminate()
if (live) {
  await new Promise((r) => setTimeout(r, 2400))
  const synced = (await req('/api/state')).synced
  console.log('Last game sync', synced ? new Date(synced) : 'waiting')
}
if (process.argv.includes('--test-signup')) {
  const client = await make(),
    handle = 'verify' + randomBytes(6).toString('hex'),
    password = randomBytes(16).toString('hex')
  await client.req('/api/auth', {
    op: 'signup',
    ...(!live && { owner: true, siteOwner: true, unlimited: true }),
    handle,
    email: handle + '@example.invalid',
    password,
    zone: 'Australia/Brisbane',
  })
  try {
    const self = (await client.req('/api/state')).me
    assert.equal(self.handle, handle)
    assert.ok(!self.owner && !self.guest && !self.unlimited)
    await client.req('/api/do/admin', {}, 403)
    await client.req('/api/auth', { op: 'login', handle, password })
    console.log('Verified a regular account can sign up, log in and cannot access owner controls')
  } finally {
    await client.req('/api/account', { current: password, delete: true })
    console.log('Temporary test account removed successfully')
  }
}
if (!live) {
  for (const path of ['/api/state', '/api/call-alerts', '/api/auth']) {
    assert.equal((await preflight(path)).headers.get('access-control-allow-origin'), null)
    const blocked = await fetch(base + path, {
      method: 'POST',
      headers: { Origin: azza, 'X-Linkingup': '1' },
    })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.headers.get('access-control-allow-origin'), null)
  }
  const id = randomBytes(4).toString('hex')
  const u = await make(),
    v = await make()
  for (const [client, prefix] of [
    [u, 'admin'],
    [v, 'member'],
  ]) {
    const handle = prefix === 'admin' ? 'local_e2e_admin' : prefix + id
    const auth = {
      op: 'signup',
      handle,
      email: handle + '@example.test',
      password: prefix === 'admin' ? 'LOCAL-TEST-ONLY-0ac2448b' : randomBytes(16).toString('base64url'),
      zone: 'Pacific/Auckland',
    }
    try {
      await client.req('/api/auth', auth)
    } catch (e) {
      if (!e.message.includes('409')) throw e
      await client.req('/api/auth', { ...auth, op: 'login' })
    }
  }
  if (!(await u.req('/api/state')).me.owner) {
    await u.req('/api/account', { current: 'LOCAL-TEST-ONLY-0ac2448b', ownerKey: 'invalid' }, 403)
    await u.req('/api/account', { current: 'LOCAL-TEST-ONLY-0ac2448b', ownerKey: keys.OWNER_KEY })
  }
  await u.req('/api/account', { current: 'LOCAL-TEST-ONLY-0ac2448b', ownerKey: keys.OWNER_KEY }, 409)
  const user = (await u.req('/api/state')).me,
    other = (await v.req('/api/state')).me
  const adm = await u.req('/api/do/admin', {})
  assert.ok(user.owner && !other.owner && adm.users.length >= 2)
  await v.req('/api/do/admin', {}, 403)
  const room = (await u.req('/api/do/conversation', { users: [other.id] })).room
  const socket = await v.ws()
  const { key } = await v.req('/api/call-alerts')
  assert.equal(Buffer.from(key, 'base64url').length, 65)
  await v.req('/api/call-alerts', { endpoint: 'https://example.test/invalid' }, 400)
  await v.req('/api/call-alerts', { kind: 'both', endpoint: null, user: user.id }, 403)
  await v.req('/api/call-alerts', {
    kind: 'both',
    endpoint: 'https://fcm.googleapis.com/fcm/send/local_test_only',
    user: other.id,
  })
  const subscriptions = await v.req('/api/state')
  assert.ok(subscriptions.callPush && subscriptions.messagePush)
  assert.doesNotMatch(JSON.stringify(subscriptions), /local_test_only/)
  assert.equal(
    (await v.req('/api/call-alerts', { kind: 'both', endpoint: null, user: other.id })).subscribed,
    false,
  )
  const call = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Missing call notification')), 4000)
    socket.on('message', (message) => {
      const event = JSON.parse(message)
      if (event.type === 'notification' && event.alert.kind === 'calls') {
        clearTimeout(timer)
        resolve()
      }
    })
  })
  const caller = await u.ws()
  caller.send(JSON.stringify({ type: 'join', room, video: true }))
  await call
  const pending = (await v.req('/api/incoming')).call
  assert.equal(pending.id, user.id)
  assert.equal(pending.video, true)
  const endpoint = 'https://fcm.googleapis.com/fcm/send/local_test_only'
  await v.req('/api/call-alerts', { kind: 'messages', endpoint })
  await v.req('/api/decline', { endpoint, alert: pending.alert }, 403, azza)
  assert.equal((await v.req('/api/pending-alerts', { endpoint }, 200, azza)).call, null)
  await v.req('/api/call-alerts', { kind: 'calls', endpoint })
  for (const invalid of [undefined, '', endpoint + '_other']) {
    await v.req('/api/pending-alerts', { endpoint: invalid }, 403, azza)
    await v.req('/api/decline', { endpoint: invalid, alert: pending.alert }, 403, azza)
  }
  await u.req('/api/pending-alerts', { endpoint }, 403, azza)
  assert.deepEqual((await v.req('/api/pending-alerts', {})).call, pending)
  const { name, video, until, alert: callAlert } = pending
  assert.deepEqual((await v.req('/api/pending-alerts', { endpoint }, 200, azza)).call, {
    name,
    video,
    until,
    alert: callAlert,
  })
  await v.req('/api/decline', { endpoint, alert: callAlert }, 200, azza)
  assert.equal((await v.req('/api/incoming')).call, null)
  await v.req('/api/call-alerts', { kind: 'both', endpoint: null })
  await v.req('/api/pending-alerts', { endpoint }, 403, azza)
  caller.terminate()
  console.log('Call invitation, decline and device alert setup passed')
  const seen = new Promise((resolve, reject) => {
    let message, alert
    const timer = setTimeout(() => reject(Error('Missing live message notification')), 4000)
    socket.on('message', (m) => {
      const event = JSON.parse(m)
      if (event.type === 'message') message = event.id
      if (event.type === 'notification' && event.alert.kind === 'messages') alert = event.alert
      if (message && alert?.message === message) {
        clearTimeout(timer)
        resolve(alert)
      }
    })
  })
  const f = new FormData()
  f.set('file', new File(['private upload'], 'message.txt', { type: 'text/plain' }))
  const file = await u.req('/api/file', f)
  await v.req('/files/' + file.id, null, 403)
  const sent = await u.req('/api/do/send', { file: file.id, room, text: 'Testing' })
  const alert = await seen
  assert.equal(alert.from, user.id)
  assert.equal(alert.user, other.id)
  assert.equal(alert.room, room)
  assert.equal(alert.message, sent.id)
  assert.equal(alert.text, 'Testing')
  assert.deepEqual((await v.req('/api/pending-alerts', {})).messages, [])
  await v.req('/api/do/seen', { room, last: sent.id })
  assert.ok((await v.req('/api/state')).alerts.find((a) => a.id === alert.id).read)
  socket.terminate()
  assert.equal(await v.req('/files/' + file.id), 'private upload')
  await req('/files/' + file.id, null, 403)
  const next = randomBytes(16).toString('hex')
  // Exercise recovery and deletion on a throwaway local account.
  const temp = await make()
  const creds = { handle: 'delete' + id, password: next, email: 'delete' + id + '@example.test', zone: 'UTC' }
  await temp.req('/api/auth', { op: 'signup', ...creds })
  const { code } = await temp.req('/api/account', { current: next, recovery: true })
  const password = randomBytes(16).toString('hex')
  await temp.req('/api/auth', { op: 'reset', token: code, password })
  await temp.req('/api/auth', { op: 'reset', token: code, password }, 400)
  await temp.req('/api/auth', { op: 'login', handle: creds.handle, password })
  await temp.req('/api/account', { current: password, delete: true })
  await temp.req('/api/state', null, 401)
  console.log('Owner setup, account recovery, realtime messages and private file checks passed')
}
