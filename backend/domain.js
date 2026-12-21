import {
  scopedMap,
  runtime,
  db,
  by,
  rows,
  put,
  get,
  check,
  required,
  clean,
  uniq,
  quota,
  uid,
} from './store.js'
import { games } from './catalog.js'
import { builtins } from '../shared.js'

export const online = scopedMap('online'),
  calls = scopedMap('calls')
export function push(ids, event) {
  for (const id of new Set(ids))
    for (const socket of online.get(id) || []) if (socket.readyState === 1) socket.send(JSON.stringify(event))
}
export const invalidate = (...ids) => push(ids.flat(), { type: 'refresh' })
export function notify(id, text, room, kind = 'general', details = {}) {
  const user = get('users', id)
  if (
    !user ||
    user.sample ||
    user.muted.includes(room) ||
    user.muted.includes(get('rooms', room)?.server) ||
    user.prefs[kind] === false
  )
    return
  const alert = put('alerts', { user: id, text: clean(text, 300), at: Date.now(), room, kind, ...details })
  if (!details.message || user.status !== 'dnd') push([id], { type: 'notification', alert })
  return alert
}
// A notification is an invitation to this specific call, never to a
// subsequent call in the same conversation. Check access again on answer.
export function incomingCall(u) {
  if (!calls.size || u.prefs.calls === false || u.status === 'dnd') return null
  const alert = by(
    'alerts',
    'user',
    u.id,
    "AND body->>'kind'='calls' ORDER BY body->>'at' DESC, rowid DESC LIMIT 1",
  )[0]
  const call = alert?.call
  if (!call || call.until <= Date.now() || u.muted.includes(alert.room)) return null
  const list = calls.get(alert.room)
  if (!list || list.get(call.id)?.callId !== call.key || list.has(u.id)) return null
  const caller = get('users', call.id)
  if (blocked(u, caller) || !get('rooms', alert.room)?.users?.includes(u.id)) return null
  return { ...call, room: alert.room, alert: alert.id, name: caller.name }
}

export function dismissCall(u, id) {
  const alert = get('alerts', id)
  check(alert && alert.user === u.id && alert.kind === 'calls')
  delete alert.call
  put('alerts', alert)
  invalidate(u.id)
}
export function userDefaults(handle, name, avatar, zone) {
  const u = {
    id: uid(),
    handle,
    name,
    avatar,
    created: Date.now(),
    status: 'online',
    friends: [],
    incoming: [],
    blocked: [],
    muted: [],
    seen: {},
    prefs: {},
    fav: [],
    play: {},
    zone,
  }
  quota(u)
  return u
}
export const blocked = (a, b) => !a || !b || a.blocked.includes(b.id) || b.blocked.includes(a.id)
export function person(u, me) {
  if (!u) return null
  const hide = blocked(me, u)
  const active =
    !hide && (u.id === me.id || u.sample || online.has(u.id)) && (u.id === me.id || u.status !== 'invisible')
  return {
    id: u.id,
    name: u.name,
    handle: u.handle,
    avatar: u.avatar,
    banner: u.banner,
    color: u.color,
    status: active ? u.status : 'offline',
    bio: hide ? '' : u.bio,
    note: active ? u.note : '',
    owner: u.owner,
    sample: u.sample,
    game:
      active && u.prefs.activity !== false && (u.sample || u.play[u.game]?.last > Date.now() - 90000)
        ? u.game
        : null,
    since: u.since,
    mutual: u.friends.filter((x) => me.friends.includes(x)),
    requested: u.incoming.includes(me.id),
  }
}
export function audience(r) {
  if (!r) return []
  if (!r.server) return r.users
  const s = get('servers', r.server)
  return s ? s.users.filter((x) => access(s, r, x)) : []
}
export const can = (s, id, perm = 'manage') =>
  s &&
  s.users.includes(id) &&
  (s.owner === id || s.roles[s.assign[id]]?.permissions.includes(perm) || s.assign[id] === 'Administrator')
export const access = (s, r, id) =>
  s.users.includes(id) && (!r.restrict || can(s, id) || s.assign[id] === r.restrict)
export function roomFor(u, id, write = false) {
  const r = get('rooms', id)
  check(r && audience(r).includes(u.id), 'This conversation is unavailable.')
  if (write && r.server) {
    const s = get('servers', r.server)
    check(!(s.timeouts[u.id] > Date.now()), 'Your server timeout is still active.')
    check(
      r.kind !== 'announcements' || can(s, u.id, 'post'),
      'Only authorised members can post announcements.',
    )
  }
  if (write && r.kind === 'dm') {
    const v = get(
      'users',
      r.users.find((x) => x !== u.id),
    )
    check(
      !blocked(u, v) && (!v.prefs.friendsOnly || v.friends.includes(u.id)),
      'This conversation is unavailable.',
    )
  }
  return r
}
export function contacts(id) {
  const u = get('users', id)
  if (!u) return []
  return uniq([
    ...u.friends,
    ...rows('rooms', "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?)", id).flatMap(
      (r) => r.users,
    ),
    ...rows('servers', "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?)", id).flatMap(
      (s) => s.users,
    ),
  ])
}
export const inServer = (u, id, perm) => {
  const s = get('servers', id)
  check(s && s.users.includes(u.id) && (!perm || can(s, u.id, perm)))
  return s
}
export function photo(value, u) {
  if (typeof value !== 'string') return ''
  if (/^(a([0-9]|1[0-5])|w[0-8]|realm)$/.test(value)) return value
  const f = get('files', value)
  if (f?.user === u.id && f.type.startsWith('image/') && !f.room) {
    put('files', { ...f, public: true })
    return f.id
  }
  return ''
}
export function makeServer(u, b) {
  const s = put('servers', {
    name: required(b.name, 50),
    icon: photo(b.icon, u) || 'w0',
    banner: photo(b.banner, u),
    owner: u.id,
    users: [u.id],
    desc: clean(b.desc, 500),
    category: clean(b.category) || 'Gaming',
    public: !u.guest && !!b.public,
    created: Date.now(),
    rules: clean(b.rules, 1200),
    roles: {
      Administrator: { color: '#fdad54', permissions: ['manage', 'moderate', 'post', 'bots', 'channels'] },
      Moderator: { color: '#50d9b5', permissions: ['moderate', 'post'] },
      Member: { color: '#a4a4b5', permissions: [] },
    },
    assign: {},
    invite: uid(),
    timeouts: {},
    banned: [],
    log: [],
    bots: {},
    points: {},
    emoji: [],
  })
  const main = put('rooms', { name: 'general', kind: 'text', server: s.id, category: 'Text channels' })
  put('rooms', { name: 'Lounge', kind: 'voice', server: s.id, category: 'Voice channels' })
  return { server: s, main }
}
export const mainRoom = (s) => by('rooms', 'server', s.id).find((x) => !x.restrict && x.kind === 'text')
export const audit = (s, what) => {
  s.log = [{ at: Date.now(), text: what }, ...s.log].slice(0, 200)
  put('servers', s)
}
export function post(r, from, text, extra = {}) {
  const m = put('messages', { at: Date.now(), room: r.id, from, text, reactions: {}, ...extra })
  push(audience(r), { type: 'message', id: m.id, room: r.id, from })
  return m
}
export function visibleMessages(u, r, before, query = '', limit = 80, section = '') {
  const exclude = u.blocked,
    where = exclude.length ? " AND body->>'from' NOT IN (" + exclude.map(() => '?').join() + ')' : ''
  const args = [r.id, Number(before) || Number.MAX_SAFE_INTEGER, ...exclude]
  let filter = "WHERE body->>'room'=? AND body->>'at'<?" + where
  if (section === 'pins') filter += " AND body->>'pin'=1"
  if (section === 'files') filter += " AND body->>'file' IS NOT NULL"
  if (section === 'links') filter += " AND instr(body->>'text','https://')>0"
  if (section === 'media')
    filter += " AND (body->>'art' IS NOT NULL OR body->>'file'->>'type' LIKE 'image/%')"
  if (query) {
    filter += " AND instr(lower(body->>'text'), lower(?))>0"
    args.push(query)
  }
  return rows('messages', filter + " ORDER BY body->>'at' DESC, rowid DESC LIMIT ?", ...args, limit).reverse()
}
export const botBy = (id) => builtins.find((x) => x.id === id) || get('bots', id)
export function botView(b, u) {
  const mine = b.owner === u.id || b.builtin
  const installs = rows('servers', "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.bots') WHERE key=?)", b.id)
  const reviews = by('ratings', 'target', b.id)
  return {
    id: b.id,
    name: b.name,
    avatar: b.avatar,
    category: b.category,
    desc: b.desc,
    owner: b.owner,
    author: get('users', b.owner)?.name || 'linkingup',
    color: b.color,
    banner: b.banner,
    visibility: b.visibility,
    builtin: b.builtin,
    commands: b.commands || b.rules.filter((r) => r.when === 'command').map((r) => r.command),
    updated: b.updated,
    perms: b.perms,
    note: b.note,
    count: installs.filter((s) => !get('users', s.owner)?.guest || s.owner === u.id).length,
    reviews,
    ...(mine
      ? {
          rules: b.rules,
          uses: b.uses,
          errors: b.errors,
          template: b.template,
          token: b.token,
          paused: b.paused,
        }
      : {}),
  }
}
function serverView(s, u) {
  const { invite, log, banned, bots, points, ...pub } = s
  pub.points = Object.fromEntries(Object.entries(points).map(([id, { xp, badge }]) => [id, { xp, badge }]))
  return {
    ...pub,
    invite: can(s, u.id) ? invite : undefined,
    log: can(s, u.id, 'moderate') ? log : [],
    banned: can(s, u.id, 'moderate') ? banned : [],
    bots: Object.fromEntries(
      Object.keys(bots).map((id) => [id, { name: botBy(id)?.name, perms: bots[id].perms }]),
    ),
  }
}
export function state(u) {
  const lastReset = u.reset
  quota(u)
  if (lastReset !== u.reset) put('users', u)
  const { password, ...me } = u
  const peers = new Set([u.id, ...u.friends, ...u.blocked, ...u.incoming])
  const servers = rows(
    'servers',
    "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?)",
    u.id,
  ).map((s) => serverView(s, u))
  const rooms = rows('rooms', "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?)", u.id)
  for (const s of servers) {
    s.users.forEach((x) => peers.add(x))
    rooms.push(...by('rooms', 'server', s.id).filter((r) => access(s, r, u.id)))
  }
  for (const r of rooms) {
    const members = audience(r)
    members.forEach((x) => peers.add(x))
    r.read = r.server
      ? 0
      : members
          .filter((x) => x !== u.id)
          .map((x) => {
            const member = get('users', x)
            return member?.prefs.readReceipts === false ? 0 : member?.seen[r.id] || 0
          })
          .sort((a, b) => b - a)[0] || 0
    r.last = visibleMessages(u, r, null, '', 1).at(-1)
    const unread = db
      .prepare(
        "SELECT count(*) n FROM messages WHERE body->>'room'=? AND body->>'at'>? AND body->>'from'!=? AND body->>'from' NOT IN (SELECT value FROM json_each(?))",
      )
      .get(r.id, u.seen[r.id] || 0, u.id, JSON.stringify(u.blocked))
    r.unread = unread.n
    r.call = [...(calls.get(r.id)?.keys() || [])]
    r.streaming = r.call.filter((id) => calls.get(r.id).get(id)?.streaming)
  }
  const outgoing = rows(
    'users',
    "WHERE EXISTS(SELECT 1 FROM json_each(body,'$.incoming') WHERE value=?)",
    u.id,
  ).map((x) => x.id)
  outgoing.forEach((x) => peers.add(x))
  const botList = [
    ...builtins,
    ...rows(
      'bots',
      "WHERE body->>'owner'=? OR (body->>'visibility'='public' AND body->>'demo'=0)",
      u.id,
    ).filter((b) => !b.hidden || u.id === b.owner),
  ]
  for (const s of servers)
    for (const id of Object.keys(s.bots))
      if (!botList.some((x) => x.id === id) && botBy(id)) botList.push(botBy(id))
  const catalog = games()
  const ratings = rows('ratings')
  for (const g of catalog) g.reviews = ratings.filter((v) => v.target === 'game:' + g.id)
  return {
    me,
    peers: Object.fromEntries([...peers].map((id) => [id, person(get('users', id), u)]).filter((e) => e[1])),
    outgoing,
    incomingCall: incomingCall(u),
    servers,
    rooms,
    bots: botList.map((b) => botView(b, u)),
    games: catalog,
    synced: get('meta', 'catalogue')?.at,
    alerts: by('alerts', 'user', u.id, "ORDER BY body->>'at' DESC LIMIT 70"),
    ice: runtime().env.ICE_SERVERS
      ? JSON.parse(runtime().env.ICE_SERVERS)
      : [{ urls: 'stun:stun.l.google.com:19302' }],
    ai: !!runtime().env.AI_URL,
  }
}
