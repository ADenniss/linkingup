// Push providers only receive an empty wake-up. The service worker fetches
// eligible notifications with the same signed-in session as the subscription.
import { Buffer } from 'node:buffer'
import { by, check, get, put, runtime } from './store.js'
import { audience, blocked, incomingCall, online } from './domain.js'

const algorithm = { name: 'ECDSA', namedCurve: 'P-256' }
const encode = (bytes) => Buffer.from(bytes).toString('base64url')
async function keys() {
  const id = 'call-push-key'
  const saved = get('meta', id)
  if (saved) return saved
  const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  const publicKey = encode(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return get('meta', id) || put('meta', { id, publicKey, privateKey })
}
export async function applicationKey() {
  return (await keys()).publicKey
}

function pushUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return
  if (url.hostname === 'fcm.googleapis.com' && /^\/(fcm|wp)\/send\//.test(url.pathname)) return url
  if (url.hostname === 'updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')) return url
  if (/^([a-z0-9-]+\.)?web\.push\.apple\.com$/.test(url.hostname) && url.pathname.length > 1) return url
  if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith('/w/')) return url
}

export function setDevicePush(session, endpoint, kind = 'calls') {
  const s = get('sessions', session)
  check(s && s.until > Date.now())
  check(kind === 'messages' || kind === 'calls' || kind === 'both')
  const messages = kind !== 'calls'
  const calls = kind !== 'messages'
  if (endpoint === null) {
    if (calls) delete s.callPush
    if (messages) {
      delete s.messagePush
      delete s.pendingMessages
    }
  } else {
    const url = pushUrl(endpoint)
    check(url, 'This browser’s push provider is unsupported.', 400)
    // One browser subscription serves both opt-ins, including after renewal.
    if (calls || s.callPush) s.callPush = url.href
    if (messages || s.messagePush) s.messagePush = url.href
  }
  put('sessions', s)
  return !!(s.callPush || s.messagePush)
}

async function wake(session, message) {
  const url = pushUrl(message ? session.messagePush : session.callPush)
  if (!url) return
  const { publicKey, privateKey } = await keys()
  const key = await crypto.subtle.importKey('jwk', privateKey, algorithm, false, ['sign'])
  const claims = {
    aud: url.origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: 'https://linkingup.azzagames.com/',
  }
  const input = encode('{"typ":"JWT","alg":"ES256"}') + '.' + encode(JSON.stringify(claims))
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(input))
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    headers: {
      Authorization: 'vapid t=' + input + '.' + encode(signature) + ', k=' + publicKey,
      TTL: message ? '60' : '30',
      Urgency: 'high',
      Topic: message ? 'linkingup-messages' : 'linkingup-call',
    },
  })
  await response.body?.cancel()
  if ([404, 410].includes(response.status)) {
    const current = get('sessions', session.id)
    if (current?.callPush === url.href) delete current.callPush
    if (current?.messagePush === url.href) {
      delete current.messagePush
      delete current.pendingMessages
    }
    if (current) put('sessions', current)
  }
}
function pushDevice(user, alert) {
  const connected = new Set(
    [...(online.get(user) || [])].filter((ws) => !ws.hidden).map((socket) => socket.session),
  )
  for (const s of by('sessions', 'user', user)) {
    if (s.until <= Date.now() || connected.has(s.id) || !(alert ? s.messagePush : s.callPush)) continue
    if (alert) {
      // Browsers can collapse several pushes. Keep the latest per conversation.
      const others = (s.pendingMessages || []).filter((item) => item.room !== alert.room)
      s.pendingMessages = [{ room: alert.room, id: alert.id }, ...others.slice(0, 7)]
      put('sessions', s)
    }
    runtime().background(wake(s, !!alert).catch(() => console.warn('Device notification delivery failed')))
  }
}
export const pushCall = (user) => pushDevice(user)
export const pushMessage = (alert) => pushDevice(alert.user, alert)

export function pendingAlerts(session, user) {
  const s = get('sessions', session)
  check(s?.user === user.id && s.until > Date.now())
  const messages = []
  if (s.messagePush && s.pendingMessages?.length) {
    for (const { id } of s.pendingMessages) {
      const a = get('alerts', id)
      if (!a || a.user !== user.id || a.read || a.at < Date.now() - 60000 || user.status === 'dnd') continue
      const r = get('rooms', a.room)
      const sender = get('users', a.from)
      if (
        !audience(r).includes(user.id) ||
        blocked(user, sender) ||
        user.muted.includes(r.id) ||
        user.muted.includes(r.server) ||
        user.prefs[a.kind] === false ||
        (r.server && a.kind === 'messages' && !user.prefs.allServers) ||
        user.seen[r.id] >= a.at ||
        get('messages', a.message)?.room !== r.id
      )
        continue
      messages.push({ id, user: user.id, sender: sender.name, room: r.id, message: a.message })
    }
    delete s.pendingMessages
    put('sessions', s)
  }
  return { messages, call: s.callPush ? incomingCall(user) : null, silent: user.prefs.sound === false }
}
