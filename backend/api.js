import {
  scopedMap,
  runtime,
  db,
  by,
  get,
  put,
  del,
  rows,
  uid,
  hash,
  verify,
  secret,
  required,
  clean,
  check,
  transaction,
  remove,
  quota,
} from './store.js'
import { timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { action } from './actions.js'
import {
  userDefaults,
  state,
  visibleMessages,
  roomFor,
  invalidate,
  contacts,
  incomingCall,
  dismissCall,
} from './domain.js'
import { refresh } from './catalog.js'
import { demo } from './sample.js'
import { release } from './bots.js'
import { applicationKey, pendingAlerts, setDevicePush } from './call-push.js'
import { reconcile, revoke } from './events.js'
const limiter = scopedMap('limiter')
export function rate(id, max = 25, ms = 60000) {
  let bucket = limiter.get(id)
  if (!bucket || bucket.until < Date.now()) limiter.set(id, (bucket = { n: 0, until: Date.now() + ms }))
  check(++bucket.n <= max, 'Too many requests. Try again shortly.', 429)
}
const validate = (handle, email) => {
  check(
    /^[a-z0-9_]{3,24}$/.test(handle) && !handle.startsWith('sample_') && !handle.startsWith('guest_'),
    'Use 3–24 letters, numbers or underscores for your username.',
    400,
  )
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length < 255, 'Enter a valid email.', 400)
}
export const allowed = {
  'image/png': ['89504e47'],
  'image/jpeg': ['ffd8ff'],
  'image/webp': ['52494646'],
  'image/gif': ['47494638'],
  'audio/mpeg': ['494433', 'fffb', 'fff3', 'fff2'],
  'audio/ogg': ['4f676753'],
  'audio/wav': ['52494646'],
  'audio/webm': ['1a45dfa3'],
  'video/webm': ['1a45dfa3'],
  'video/mp4': ['000000'],
  'audio/mp4': ['000000'],
  'application/pdf': ['25504446'],
  'text/plain': [''],
  'application/zip': ['504b0304'],
}

// Only the Azza Games notification worker needs credentialed cross-origin
// requests. Subscription changes and the rest of the API stay same-origin.
export function alertCors(method, path, headers) {
  if (headers.origin !== 'https://azzagames.com') return
  if (path !== '/api/pending-alerts' && path !== '/api/decline') return
  if (method !== 'POST' && !(method === 'OPTIONS' && headers['access-control-request-method'] === 'POST'))
    return
  return {
    'Access-Control-Allow-Origin': headers.origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type, X-Linkingup',
    Vary: 'Origin',
  }
}

export function routes(app, { site, sendReset }) {
  const secure = site.startsWith('https:')
  const cookie = secure ? '__Host-linkingup' : 'linkingup'
  const origin = (req) => !req.headers.origin || req.headers.origin === (site || 'http://' + req.headers.host)
  const session = (req) =>
    hash(
      (req.headers.cookie || '')
        .split(/;\s*/)
        .find((x) => x.startsWith(cookie + '='))
        ?.split('=')[1] || '',
    )
  function authorise(req) {
    const s = get('sessions', session(req))
    return s?.until > Date.now() ? get('users', s.user) : null
  }
  function checkAlertEndpoint(req, callsOnly = false) {
    if (!req.azzaAlerts) return
    const endpoint = req.body?.endpoint
    check(typeof endpoint === 'string' && endpoint.length)
    const device = get('sessions', session(req))
    const matches = (saved) => saved && timingSafeEqual(Buffer.from(hash(saved)), Buffer.from(hash(endpoint)))
    check(matches(device?.callPush) || (!callsOnly && matches(device?.messagePush)))
  }
  function login(req, res, u) {
    const token = uid() + uid(),
      ttl = u.guest ? 2 * 3600000 : 30 * 86400000
    del('sessions', session(req))
    put('sessions', { id: hash(token), user: u.id, until: Date.now() + ttl })
    res.cookie(cookie, token, { maxAge: ttl, httpOnly: true, sameSite: 'lax', secure, path: '/' })
  }
  app.post('/api/auth', async (req, res) => {
    const { op, password, zone, token } = req.body
    const handle = clean(req.body.handle, 254).toLowerCase(),
      email = clean(req.body.email, 255).toLowerCase()
    rate('auth' + req.ip, 40)
    if (op === 'logout') {
      del('sessions', session(req))
      res.clearCookie(cookie)
      return res.json({})
    }
    if (op === 'guest') {
      const existing = authorise(req)
      if (existing) return res.json({})
      rate('guest' + req.ip, 15)
      const u = transaction(() => demo(zone))
      login(req, res, u)
      return res.json({})
    }
    if (op === 'forgot') {
      rate('forgot' + req.ip, 5)
      check(
        sendReset && site,
        'Email delivery is unavailable. Use your single-use recovery code instead.',
        503,
      )
      const u = by('users', 'email', email)[0]
      if (u) {
        const value = uid() + uid()
        put('resets', { id: hash(value), user: u.id, until: Date.now() + 1800000 })
        runtime().background(
          sendReset(u.email, site + '/#reset/' + value).catch(() => console.error('Mail delivery failed')),
        )
      }
      return res.json({})
    }
    let u
    if (op === 'signup') {
      rate('signup' + req.ip, 8, 600000)
      validate(handle, email)
      u = userDefaults(
        handle,
        required(req.body.name || handle, 36),
        'a' + ((Number(req.body.avatar) || 0) % 16),
        zone,
      )
      u.password = await secret(password)
      u.email = email
      check(
        !by('users', 'handle', handle).length && !by('users', 'email', email).length,
        'Username or email already registered.',
        409,
      )
      if (
        runtime().env.ACCESS !== 'public' &&
        req.siteOwner &&
        !rows('users', "WHERE body->>'owner'=1").length
      )
        u.owner = true
      put('users', u)
    } else if (op === 'reset') {
      const encoded = await secret(password),
        key = hash(clean(token))
      const r = get('resets', key)
      check(r?.until > Date.now(), 'This reset link has expired.', 400)
      u = get('users', r.user)
      check(u)
      u.password = encoded
      put('users', u)
      dropSessions(u.id)
      for (const item of by('resets', 'user', u.id)) del('resets', item.id)
    } else {
      u = by('users', handle.includes('@') ? 'email' : 'handle', handle)[0]
      check(await verify(password, u?.password), 'Incorrect username or password.', 401)
      u = get('users', u.id)
      quota(u, Date.now(), zone)
      put('users', u)
    }
    login(req, res, u)
    res.json({})
  })
  app.post('/hooks/catalogue', async (req, res) => {
    check(runtime().env.SYNC_SECRET && req.headers.authorization === 'Bearer ' + runtime().env.SYNC_SECRET)
    const updates = await refresh(release)
    invalidate(rows('users').map((u) => u.id))
    res.json({ added: updates.length })
  })
  app.post('/hooks/score', (req, res) => {
    const { game, user, score } = req.body
    const configured = JSON.parse(runtime().env.SCORE_KEYS || '{}')
    const key = Object.hasOwn(configured, game) && configured[game]
    check(
      key &&
        req.headers.authorization === 'Bearer ' + key &&
        get('games', game) &&
        get('users', user) &&
        !get('users', user).guest &&
        Number.isSafeInteger(score) &&
        score >= 0,
    )
    const id = game + ':' + user
    if ((get('scores', id)?.score ?? -1) < score) put('scores', { id, game, user, score, at: Date.now() })
    res.json({ ok: true })
  })
  app.get('/api/state', (req, res) => {
    rate('state' + req.user.id, 360)
    const device = get('sessions', session(req))
    res.json({ ...state(req.user), callPush: !!device?.callPush, messagePush: !!device?.messagePush })
  })
  app.get('/api/incoming', (req, res) => {
    rate('incoming' + req.user.id, 60)
    res.json({ call: incomingCall(req.user), silent: req.user.prefs.sound === false })
  })
  app.post('/api/decline', (req, res) => {
    rate('decline' + req.user.id, 60)
    checkAlertEndpoint(req, true)
    dismissCall(req.user, req.body.alert)
    res.json({})
  })
  app.post('/api/pending-alerts', (req, res) => {
    rate('pending' + req.user.id, 180)
    checkAlertEndpoint(req)
    const result = pendingAlerts(session(req), req.user)
    if (req.azzaAlerts && result.call) {
      const { name, video, until, alert } = result.call
      result.call = { name, video, until, alert }
    }
    res.json(result)
  })
  app.get('/api/call-alerts', async (req, res) => {
    check(!req.user.guest, 'Sign in to enable device alerts.')
    rate('push' + req.user.id, 30)
    res.json({ key: await applicationKey() })
  })
  app.post('/api/call-alerts', (req, res) => {
    check(!req.user.guest, 'Sign in to enable device alerts.')
    check(!req.body.user || req.body.user === req.user.id, 'Your account changed. Reload linkingup.')
    rate('push' + req.user.id, 30)
    const subscribed = setDevicePush(session(req), req.body.endpoint, req.body.kind)
    res.json({ subscribed })
  })
  app.get('/api/messages/:id', (req, res) => {
    const u = req.user,
      r = roomFor(u, req.params.id)
    rate('messages' + u.id, 360)
    if (req.query.around) {
      const target = get('messages', req.query.around)
      if (target?.room !== r.id || u.blocked.includes(target.from)) return res.json([])
      return res.json(visibleMessages(u, r, target.at + 1))
    }
    const result = visibleMessages(
      u,
      r,
      req.query.before,
      clean(req.query.q, 120),
      req.query.section ? 300 : 80,
      req.query.section,
    )
    res.json(result)
  })
  app.post('/api/account', async (req, res) => {
    const b = req.body
    rate('sensitive' + req.user.id, 10)
    check(
      !req.user.guest && (await verify(b.current, req.user.password)),
      'Check your current password.',
      400,
    )
    const encoded = b.password ? await secret(b.password) : null
    const u = authorise(req)
    check(u)
    if (Object.hasOwn(b, 'ownerKey')) {
      rate('claim' + req.ip, 5, 600000)
      const { OWNER_KEY, ACCESS } = runtime().env
      check(
        ACCESS === 'public' &&
          OWNER_KEY &&
          typeof b.ownerKey === 'string' &&
          timingSafeEqual(Buffer.from(hash(b.ownerKey.trim())), Buffer.from(hash(OWNER_KEY))),
        'Check your private owner key.',
        403,
      )
      // Check and write together so only one authenticated account can complete setup.
      transaction(() => {
        check(!rows('users', "WHERE body->>'owner'=1").length, 'The owner has already been set up.', 409)
        u.owner = true
        put('users', u)
      })
      invalidate(u.id)
      return res.json({ owner: true })
    }
    if (b.recovery) {
      for (const item of by('resets', 'user', u.id)) if (item.backup) del('resets', item.id)
      const code = uid() + uid()
      put('resets', { id: hash(code), user: u.id, backup: true, until: Date.now() + 365 * 86400000 })
      return res.json({ code })
    }
    if (b.delete) {
      check(!u.owner, 'The website owner account is protected.')
      check(!by('servers', 'owner', u.id).length, 'Delete or transfer your servers first.')
      transaction(() => deleteUser(u))
      res.clearCookie(cookie)
      return res.json({})
    }
    const handle = clean(b.handle).toLowerCase(),
      email = clean(b.email, 255).toLowerCase()
    validate(handle, email)
    check(
      ![...by('users', 'handle', handle), ...by('users', 'email', email)].some((x) => x.id !== u.id),
      'This username or email is already taken.',
      409,
    )
    Object.assign(u, { handle, email, password: encoded || u.password })
    put('users', u)
    for (const item of by('resets', 'user', u.id)) del('resets', item.id)
    dropSessions(u.id)
    login(req, res, u)
    res.json({})
  })
  app.post('/api/do/:op', (req, res) => {
    const u = req.user,
      op = req.params.op
    rate('api' + u.id, 350)
    if (op === 'server' && req.body.op === 'create') rate('createserver' + u.id, 10, 600000)
    if (op === 'send') rate('chat' + u.id, 12, 5000)
    if (op === 'try') rate('test' + u.id, 45)
    if (['report', 'friend', 'conversation', 'server', 'find'].includes(op)) rate('community' + u.id, 60)
    const result = transaction(() => action(u, op, req.body))
    if (['server', 'group', 'friend', 'bot', 'message'].includes(op)) reconcile()
    if (!['seen', 'find', 'try', 'scores', 'discover', 'lookup', 'admin'].includes(op)) invalidate(u.id)
    res.json(result ?? {})
  })
  return { authorise, origin, session }
}
function dropSessions(id) {
  for (const s of by('sessions', 'user', id)) del('sessions', s.id)
  revoke(id)
}
function deleteUser(u) {
  const ids = contacts(u.id)
  dropSessions(u.id)
  for (const b of by('bots', 'owner', u.id)) action(u, 'bot', { id: b.id, op: 'delete' })
  for (const s of rows('servers'))
    if (s.users.includes(u.id)) {
      if (s.owner === u.id) action(u, 'server', { op: 'delete', id: s.id })
      else {
        s.users = remove(s.users, u.id)
        delete s.assign[u.id]
        delete s.points[u.id]
        put('servers', s)
      }
    }
  for (const r of rows('rooms'))
    if (r.users?.includes(u.id)) {
      if (u.guest || r.users.length === 1) {
        db.prepare("DELETE FROM messages WHERE body->>'room'=?").run(r.id)
        del('rooms', r.id)
      } else {
        r.users = remove(r.users, u.id)
        if (r.owner === u.id) r.owner = r.users[0]
        put('rooms', r)
      }
    }
  for (const v of rows('users'))
    if (['friends', 'incoming', 'blocked'].some((k) => v[k].includes(u.id))) {
      for (const key of ['friends', 'incoming', 'blocked']) v[key] = remove(v[key], u.id)
      put('users', v)
    }
  for (const t of ['history', 'ratings', 'alerts', 'resets', 'scores', 'files'])
    for (const row of by(t, 'user', u.id)) del(t, row.id)
  db.prepare("DELETE FROM messages WHERE body->>'from'=?").run(u.id)
  del('users', u.id)
  invalidate(ids)
}
export function cleanup() {
  for (const t of ['sessions', 'resets'])
    db.prepare(`DELETE FROM ${t} WHERE body->>'until'<?`).run(Date.now())
  for (const u of rows('users', "WHERE body->>'guest'=1"))
    if (!by('sessions', 'user', u.id).length) transaction(() => deleteUser(u))
  for (const [id, b] of limiter) if (b.until < Date.now()) limiter.delete(id)
}
