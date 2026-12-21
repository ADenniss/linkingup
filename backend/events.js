import { get, check, uid, runtime } from './store.js'
import {
  online,
  calls,
  contacts,
  push,
  notify,
  invalidate,
  roomFor,
  audience,
  blocked,
  incomingCall,
  dismissCall,
} from './domain.js'
import { pushCall } from './call-push.js'
import { runBots } from './bots.js'

function leave(ws) {
  const id = ws.user,
    room = ws.room,
    list = calls.get(room)
  if (!list?.has(id)) return
  list.delete(id)
  delete ws.room
  delete ws.callId
  delete ws.streaming
  ws.persist?.()
  for (const peer of list.values()) peer.send(JSON.stringify({ type: 'left', id, room }))
  if (!list.size) calls.delete(room)
  invalidate(audience(get('rooms', room)))
}
export function revoke(user) {
  for (const ws of online.get(user) || []) ws.close(4001)
}
export function reconcile() {
  for (const [id, list] of calls) {
    const allowed = audience(get('rooms', id))
    for (const ws of list.values())
      if (
        !allowed.includes(ws.user) ||
        get('servers', get('rooms', id)?.server)?.timeouts[ws.user] > Date.now() ||
        (get('rooms', id)?.kind === 'dm' &&
          allowed.some((x) => x !== ws.user && blocked(get('users', x), get('users', ws.user))))
      ) {
        ws.send(JSON.stringify({ type: 'removed' }))
        leave(ws)
      }
  }
}

export function connect(ws, restored = false) {
  const id = ws.user
  if (!online.has(id)) online.set(id, new Set())
  online.get(id).add(ws)
  if (ws.room) {
    if (!calls.has(ws.room)) calls.set(ws.room, new Map())
    calls.get(ws.room).set(id, ws)
  }
  if (!restored) invalidate(contacts(id))
}

// Tabs from the previous release re-evaluate notification permission on a
// normal reconnect. Unlike session expiry (4001), this keeps the page mounted.
export function checkLegacyTab(ws) {
  if (ws.checkedAlerts || ws.readyState !== 1) return
  ws.checkedAlerts = true
  ws.persist?.()
  if (ws.hidden || ws.room) return
  const session = get('sessions', ws.session)
  if (!session || session.user !== ws.user || session.callPush || session.messagePush) return
  const user = get('users', ws.user)
  if (!user || user.guest || user.sample || user.prefs.desktop || incomingCall(user)) return
  ws.close(4003, 'Check notification preferences')
}

export function disconnect(ws) {
  const id = ws.user
  leave(ws)
  const peers = online.get(id)
  peers?.delete(ws)
  if (!peers?.size) {
    online.delete(id)
    invalidate(contacts(id))
  }
}
export function handleEvent(ws, raw, user) {
  const id = ws.user
  if (!ws.then || Date.now() - ws.then > 5000) {
    ws.count = 0
    ws.then = Date.now()
  }
  if (++ws.count > 500 || raw.length > 64000) return ws.close(4002)
  let e
  try {
    e = JSON.parse(raw)
    if (!user) return ws.close(4001)
    if (e.type === 'leave') return leave(ws)
    if (e.type === 'visibility') {
      ws.hidden = !!e.hidden
      return
    }
    const r = roomFor(user, e.room, true),
      ids = audience(r).filter((x) => x !== id && !blocked(user, get('users', x)))
    if (e.type === 'stream' && ws.room === r.id) {
      ws.streaming = !!e.live
      invalidate(audience(r))
      return
    }
    if (e.type === 'typing') return push(ids, { type: 'typing', room: r.id, id })
    if (e.type === 'join') {
      const incoming = incomingCall(user)
      if (e.answer) check(incoming?.alert === e.answer && incoming.room === r.id, 'This call has ended.')
      if (ws.room) leave(ws)
      const list = calls.get(r.id) || new Map()
      if (list.has(id)) {
        const previous = list.get(id)
        previous.send(JSON.stringify({ type: 'removed' }))
        leave(previous)
      }
      check(list.size < 10, 'This call is full.')
      if (incoming?.room === r.id) dismissCall(user, incoming.alert)
      if (!list.size && !r.server && !user.guest) {
        const limiter = runtime().limiter
        const key = 'call:' + id
        if (!(limiter.get(key)?.until > Date.now())) limiter.set(key, { n: 0, until: Date.now() + 60000 })
        check(++limiter.get(key).n <= 12, 'Please wait before starting another call.', 429)
      }
      ws.room = r.id
      ws.callId = uid()
      ws.send(JSON.stringify({ type: 'peers', room: r.id, ids: [...list.keys()] }))
      if (!list.size && !r.server)
        for (const other of ids) {
          const v = get('users', other)
          if (v.prefs.calls === false || v.muted.includes(r.id) || v.status === 'dnd') continue
          notify(other, user.name + ' called', r.id, 'calls', {
            call: {
              key: ws.callId,
              id,
              video: !!e.video,
              until: Date.now() + 30000,
            },
          })
          if (!v.sample) pushCall(other)
        }
      list.set(id, ws)
      calls.set(r.id, list)
      if (r.server) runBots(get('servers', r.server), r, user, 'voice')
      invalidate(audience(r))
      return
    }
    if (e.type === 'signal' && r.id === ws.room && ids.includes(e.to)) {
      const target = calls.get(r.id)?.get(e.to)
      target?.send(JSON.stringify({ type: 'signal', room: r.id, id, data: e.data }))
    }
  } catch (err) {
    ws.send(
      JSON.stringify({
        type: 'error',
        call: e?.type === 'join',
        message: err.status ? err.message : 'Unable to send event',
      }),
    )
  }
}
