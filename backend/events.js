import { get, check } from './store.js'
import { online, calls, contacts, push, notify, invalidate, roomFor, audience, blocked } from './domain.js'
import { runBots } from './bots.js'

function leave(ws) {
  const id = ws.user,
    room = ws.room,
    list = calls.get(room)
  if (!list?.has(id)) return
  list.delete(id)
  delete ws.room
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
    const r = roomFor(user, e.room, true),
      ids = audience(r).filter((x) => x !== id && !blocked(user, get('users', x)))
    if (e.type === 'stream' && ws.room === r.id) {
      ws.streaming = !!e.live
      invalidate(audience(r))
      return
    }
    if (e.type === 'typing') return push(ids, { type: 'typing', room: r.id, id })
    if (e.type === 'join') {
      if (ws.room) leave(ws)
      const list = calls.get(r.id) || new Map()
      if (list.has(id)) {
        const previous = list.get(id)
        previous.send(JSON.stringify({ type: 'removed' }))
        leave(previous)
      }
      check(list.size < 10, 'This call is full.')
      ws.room = r.id
      ws.send(JSON.stringify({ type: 'peers', room: r.id, ids: [...list.keys()] }))
      if (!list.size && !r.server)
        for (const other of ids) {
          const v = get('users', other)
          if (v.prefs.calls === false || v.muted.includes(r.id) || v.status === 'dnd') continue
          push([other], { type: 'ring', room: r.id, id, video: !!e.video })
          notify(other, user.name + ' called', r.id, 'calls')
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
