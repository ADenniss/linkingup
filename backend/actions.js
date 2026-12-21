import {
  get,
  put,
  by,
  check,
  required,
  clean,
  uniq,
  remove,
  toggle,
  del,
  uid,
  rows,
  quota,
  db,
} from './store.js'
import {
  photo,
  can,
  inServer,
  notify,
  post,
  audit,
  invalidate,
  mainRoom,
  push,
  person,
  blocked,
  roomFor,
  audience,
  contacts,
  makeServer,
  botBy,
  botView,
} from './domain.js'
import { moderate, botAction, runBots, tryBot } from './bots.js'
import { pushMessage } from './call-push.js'
import { channelTypes, permissions } from '../shared.js'

const people = (u, ids) =>
  uniq(ids.slice(0, 48)).map((id) => {
    const x = get('users', id)
    check(x && u.friends.includes(x.id) && !blocked(u, x), 'Choose friends who can receive messages.')
    return id
  })
function relationship(u, b) {
  const v = get('users', b.id)
  check(v && v.id !== u.id && !v.guest && !!v.sample === !!u.guest, 'User unavailable.')
  switch (b.op) {
    case 'request':
      check(
        !blocked(u, v) &&
          !v.prefs.noRequests &&
          !v.incoming.includes(u.id) &&
          !u.friends.includes(v.id) &&
          !u.incoming.includes(v.id),
        'Cannot send this request.',
      )
      v.incoming.push(u.id)
      notify(v.id, u.name + ' sent you a friend request.', null, 'requests')
      break
    case 'accept':
      check(u.incoming.includes(v.id) && !blocked(u, v))
      u.incoming = remove(u.incoming, v.id)
      u.friends.push(v.id)
      v.friends.push(u.id)
      notify(v.id, u.name + ' accepted your friend request.', null, 'requests')
      break
    case 'unblock':
      u.blocked = remove(u.blocked, v.id)
      break
    case 'remove':
    case 'block':
    case 'decline':
      if (b.op === 'block') u.blocked = uniq([...u.blocked, v.id])
      u.incoming = remove(u.incoming, v.id)
      v.incoming = remove(v.incoming, u.id)
      if (b.op !== 'decline') {
        u.friends = remove(u.friends, v.id)
        v.friends = remove(v.friends, u.id)
      }
      break
    default:
      check(false)
  }
  if (!v.sample) put('users', v)
  put('users', u)
  invalidate(v.id)
}
function serverAction(u, b) {
  if (b.op === 'create') {
    const { server: s, main } = makeServer(u, b)
    return { room: main.id, server: s.id }
  }
  if (b.op === 'join') {
    const s = b.invite ? by('servers', 'invite', clean(b.invite, 100))[0] : get('servers', b.id)
    check(
      s &&
        !u.guest &&
        (s.public || s.invite === b.invite) &&
        !get('users', s.owner)?.guest &&
        !s.banned.includes(u.id),
      'This invite is unavailable.',
    )
    if (!s.users.includes(u.id)) {
      s.users.push(u.id)
      audit(s, u.name + ' joined')
      runBots(s, mainRoom(s), u, 'join')
      invalidate(s.users)
    }
    return { room: mainRoom(s).id, server: s.id }
  }
  const s = inServer(u, b.id)
  const manage = can(s, u.id),
    id = b.user
  let msg = ''
  switch (b.op) {
    case 'invite': {
      check(manage && u.friends.includes(id) && !blocked(u, get('users', id)))
      const dm = action(u, 'conversation', { users: [id] })
      action(u, 'send', { room: dm.room, text: 'Join ' + s.name, invite: s.invite })
      return
    }
    case 'leave':
      check(s.owner !== u.id, 'Transfer ownership or delete the server first.')
      runBots(s, mainRoom(s), u, 'leave')
      s.users = remove(s.users, u.id)
      delete s.assign[u.id]
      msg = 'left'
      break
    case 'delete':
      check(s.owner === u.id)
      for (const r of by('rooms', 'server', s.id)) eraseRoom(r)
      del('servers', s.id)
      invalidate(s.users)
      return
    case 'edit':
      check(manage)
      Object.assign(s, {
        name: required(b.name, 50),
        desc: clean(b.desc, 500),
        category: clean(b.category),
        public: !u.guest && !!b.public,
        rules: clean(b.rules, 1200),
        icon: photo(b.icon, u) || s.icon,
        banner: photo(b.banner, u),
      })
      msg = 'updated the server'
      break
    case 'rotate':
      check(manage)
      s.invite = uid()
      msg = 'reset the invite link'
      break
    case 'channel': {
      check(can(s, u.id, 'channels') && channelTypes.includes(b.kind))
      const restrict = b.restrict || (b.kind === 'private' && 'Administrator') || ''
      check(!restrict || Object.hasOwn(s.roles, restrict))
      const room = put('rooms', {
        name: required(b.name, 40),
        kind: b.kind,
        category: clean(b.category, 32) || 'Channels',
        server: s.id,
        restrict,
      })
      audit(s, u.name + ' created #' + room.name)
      invalidate(s.users)
      return { room: room.id }
    }
    case 'deleteChannel': {
      const r = roomFor(u, b.room)
      check(
        r.server === s.id && can(s, u.id, 'channels') && mainRoom(s).id !== r.id,
        'You cannot delete this channel.',
      )
      eraseRoom(r)
      msg = 'deleted #' + r.name
      break
    }
    case 'role': {
      check(s.owner === u.id)
      const name = required(b.name, 25)
      check(
        !Object.hasOwn(Object.prototype, name) && !['Administrator', 'Moderator', 'Member'].includes(name),
        'Use a different role name.',
        400,
      )
      s.roles[name] = {
        color: clean(b.color, 7),
        permissions: permissions.filter((p) => b.permissions?.includes(p)),
      }
      msg = 'configured ' + name
      break
    }
    case 'assign':
      check(s.owner === u.id && id !== u.id && s.users.includes(id) && Object.hasOwn(s.roles, b.role))
      s.assign[id] = b.role
      msg = 'assigned ' + b.role + ' to ' + get('users', id).name
      break
    case 'emoji': {
      check(manage && s.emoji.length < 64)
      const src = photo(b.src, u)
      check(src, 'Select an image.', 400)
      s.emoji.push({ name: required(b.name, 24), src, sticker: !!b.sticker })
      msg = 'added artwork'
      break
    }
    case 'unban':
      check(can(s, u.id, 'moderate'))
      s.banned = remove(s.banned, id)
      msg = 'lifted a ban'
      break
    case 'warn':
    case 'timeout':
    case 'kick':
    case 'ban':
      return moderate(u, s, id, b.op, b.seconds)
    default:
      check(false)
  }
  audit(s, u.name + ' ' + msg)
  invalidate(s.users)
}
function eraseRoom(r) {
  db.prepare("DELETE FROM messages WHERE body->>'room'=?").run(r.id)
  del('rooms', r.id)
}
function messagePreview(m) {
  if (m.text) return m.text
  if (m.game) return 'Shared a game'
  if (m.art) return m.sticker ? 'Sent a sticker' : 'Sent an emoji'
  if (m.file?.type.startsWith('audio/')) return 'Sent a voice message'
  if (m.file?.type.startsWith('image/')) return 'Shared a photo'
  if (m.file?.type.startsWith('video/')) return 'Shared a video'
  return 'Shared a file'
}
function send(u, b) {
  const r = roomFor(u, b.room, true),
    s = get('servers', r.server)
  const text = clean(b.text, 4000),
    extra = {}
  if (b.game) {
    check(get('games', b.game) && !get('games', b.game).removed)
    extra.game = b.game
    if (b.tournament) extra.contest = { players: { [u.id]: null }, closed: false }
  }
  if (b.invite) {
    check(by('servers', 'invite', b.invite).some((g) => can(g, u.id)))
    extra.invite = b.invite
  }
  if (b.reply) {
    const m = get('messages', b.reply)
    check(m && m.room === r.id)
    extra.reply = m.id
  }
  if (b.file) {
    const f = get('files', b.file)
    check(f && f.user === u.id && !f.room && !f.public)
    f.room = r.id
    put('files', f)
    extra.file = { id: f.id, type: f.type, name: f.name }
  }
  if (b.art) {
    const x = s?.emoji.find((a) => a.src === b.art)
    check(x || /^(w[0-8]|a\d{1,2}|realm)$/.test(b.art))
    extra.art = b.art
    extra.sticker = !!b.sticker
  }
  if (b.forward) {
    const m = get('messages', b.forward)
    check(m)
    roomFor(u, m.room)
    check(m.text || m.art || m.file || m.game, 'There is no content to forward.', 400)
    extra.forwarded = true
    extra.art = m.art
    extra.game = m.game
    extra.text = m.text
    if (m.file) {
      const f = get('files', m.file.id)
      check(f)
      const copy = put('files', { ...f, id: uid(), room: r.id, user: u.id, path: f.path || f.id })
      extra.file = { ...m.file, id: copy.id }
    }
  }
  check(text || extra.file || extra.art || extra.game || b.forward, 'Write a message first.', 400)
  const m = post(r, u.id, text, extra)
  u.seen[r.id] = m.at
  put('users', u)
  const mentions = new Set((m.text || '').toLowerCase().match(/(?<![a-z0-9_])@[a-z0-9_]+/g))
  const replyTo = get('messages', extra.reply)?.from
  for (const id of audience(r)) {
    const v = get('users', id)
    if (id === u.id || blocked(u, v)) continue
    const ping = mentions.has('@' + v.handle) || replyTo === id
    if (s && !ping && !v.prefs.allServers) continue
    const alert = notify(id, messagePreview(m), r.id, ping ? 'mentions' : 'messages', {
      message: m.id,
      from: u.id,
      sender: u.name,
      at: m.at,
    })
    if (alert && v.status !== 'dnd') pushMessage(alert)
  }
  if (s) runBots(s, r, u, text.startsWith('/') ? 'command' : 'message', text)
  return { id: m.id }
}
function editMessage(u, b) {
  const m = get('messages', b.id)
  check(m)
  const r = roomFor(u, m.room, true),
    s = get('servers', r.server)
  if (b.op === 'delete') {
    check(m.from === u.id || can(s, u.id, 'moderate'))
    del('messages', m.id)
    if (m.file) del('files', m.file.id)
    if (s && m.from !== u.id) audit(s, u.name + ' removed a message')
    invalidate(audience(r))
    return
  }
  switch (b.op) {
    case 'edit':
      check(m.from === u.id)
      m.text = required(b.text, 4000)
      m.edited = true
      break
    case 'pin':
      check(!s || can(s, u.id, 'post'))
      m.pin = !m.pin
      break
    case 'react': {
      const e = required(b.emoji, 16)
      check(!Object.hasOwn(Object.prototype, e))
      check(m.reactions[e] || Object.keys(m.reactions).length < 40, 'Reaction limit reached.', 400)
      m.reactions[e] = toggle(m.reactions[e] || [], u.id)
      if (!m.reactions[e].length) delete m.reactions[e]
      else if (s) runBots(s, r, u, 'reaction', e)
      break
    }
    case 'contest': {
      check(m.contest && !m.contest.closed, 'Tournament is closed.')
      if (b.close) {
        check(m.from === u.id || can(s, u.id, 'moderate'))
        m.contest.closed = true
      } else if (b.score != null) {
        check(Number.isSafeInteger(b.score) && b.score >= 0, 'Enter a non-negative whole number.', 400)
        m.contest.players[u.id] = Math.max(m.contest.players[u.id] || 0, b.score)
      } else m.contest.players[u.id] ??= null
      break
    }
    case 'vote':
      check(m.poll && m.poll.options[b.vote] && Number.isInteger(b.vote))
      m.poll.votes[u.id] = b.vote
      break
    case 'button':
      check(s && m.bot && m.button)
      runBots(s, r, u, 'button', m.button, '', m.bot.id)
      break
    default:
      check(false)
  }
  put('messages', m)
  invalidate(audience(r))
}
export function action(u, op, b) {
  switch (op) {
    case 'profile': {
      const name = required(b.name, 36)
      Object.assign(u, {
        name,
        bio: clean(b.bio, 500),
        note: clean(b.note, 90),
        color: clean(b.color, 7),
        avatar: photo(b.avatar, u) || u.avatar,
        banner: photo(b.banner, u),
      })
      put('users', u)
      invalidate(contacts(u.id))
      return
    }
    case 'prefs':
      for (const key of [
        'friendsOnly',
        'noRequests',
        'activity',
        'requests',
        'mentions',
        'messages',
        'games',
        'allServers',
        'sound',
        'desktop',
        'calls',
        'noise',
        'reduced',
        'theme',
        'font',
        'language',
        'accent',
        'mic',
        'speaker',
        'camera',
        'tone',
        'background',
        'customTone',
        'readReceipts',
      ]) {
        if (Object.hasOwn(b, key) && ['boolean', 'number', 'string'].includes(typeof b[key]))
          u.prefs[key] = typeof b[key] === 'string' ? clean(b[key], 256) : b[key]
      }
      if (['online', 'idle', 'dnd', 'invisible'].includes(b.status)) u.status = b.status
      if (b.zone) quota(u, Date.now(), b.zone)
      put('users', u)
      invalidate(contacts(u.id))
      return
    case 'mute':
      u.muted = toggle(u.muted, clean(b.id))
      put('users', u)
      return
    case 'find': {
      const q = clean(b.q).toLowerCase().replace(/^@/, '')
      if (!q) return []
      return rows(
        'users',
        "WHERE (instr(body->>'handle',?) OR instr(lower(body->>'name'),?)) AND coalesce(body->>'sample',0)=? AND body->>'guest' IS NULL LIMIT 30",
        q,
        q,
        +!!u.guest,
      )
        .filter((x) => x.id !== u.id && !x.blocked.includes(u.id))
        .map((x) => person(x, u))
    }
    case 'friend':
      return relationship(u, b)
    case 'conversation': {
      const ids = uniq(b.users || [])
      check(ids.length, 'Choose at least one person.', 400)
      let r
      if (ids.length === 1 && !b.group) {
        const v = get('users', ids[0])
        check(
          v &&
            v.id !== u.id &&
            !v.guest &&
            !!v.sample === !!u.guest &&
            !blocked(u, v) &&
            (!v.prefs.friendsOnly || v.friends.includes(u.id)),
          'This person is unavailable.',
        )
        r =
          rows(
            'rooms',
            "WHERE body->>'kind'='dm' AND EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?) AND EXISTS(SELECT 1 FROM json_each(body,'$.users') WHERE value=?)",
            u.id,
            v.id,
          )[0] || put('rooms', { kind: 'dm', users: [u.id, v.id] })
      } else
        r = put('rooms', {
          kind: 'group',
          name: required(b.name, 60),
          owner: u.id,
          users: [u.id, ...people(u, ids)],
          icon: photo(b.icon, u) || 'w0',
        })
      invalidate(r.users)
      return { room: r.id }
    }
    case 'group': {
      const r = roomFor(u, b.room)
      check(r.kind === 'group')
      const before = r.users
      if (b.leave) {
        r.users = remove(r.users, u.id)
        if (r.owner === u.id) r.owner = r.users[0]
      } else {
        check(r.owner === u.id, 'Only the group owner can edit this group.')
        r.users = uniq([...r.users, ...people(u, b.users || [])])
        if (b.name) r.name = required(b.name, 60)
        if (b.icon) r.icon = photo(b.icon, u) || r.icon
        if (b.remove && b.remove !== u.id) r.users = remove(r.users, b.remove)
      }
      if (!r.users.length) eraseRoom(r)
      else put('rooms', r)
      invalidate(before, r.users)
      return
    }
    case 'seen': {
      const r = roomFor(u, b.room)
      const last = get('messages', b.last)
      if (last?.room === r.id && last.at > (u.seen[r.id] || 0)) {
        u.seen[r.id] = last.at
        put('users', u)
        db.prepare(
          `UPDATE alerts SET body=json_set(body,'$.read',json('true'))
           WHERE body->>'user'=? AND body->>'room'=? AND body->>'at'<=?
           AND body->>'message' IS NOT NULL AND body->>'read' IS NULL`,
        ).run(u.id, r.id, last.at)
        if (!r.server && u.prefs.readReceipts !== false)
          push(audience(r), { type: 'seen', room: r.id, by: u.id, at: last.at })
      }
      return
    }
    case 'alerts':
      if (b.id !== undefined) {
        const alert = get('alerts', b.id)
        check(alert?.user === u.id)
        if (!alert.read) put('alerts', { ...alert, read: true })
        return
      }
      for (const a of by('alerts', 'user', u.id)) if (!a.read) put('alerts', { ...a, read: true })
      return
    case 'send':
      return send(u, b)
    case 'message':
      return editMessage(u, b)
    case 'server':
      return serverAction(u, b)
    case 'discover':
      return rows('servers', "WHERE body->>'public'=1")
        .filter((s) => !s.banned.includes(u.id))
        .map((s) => ({
          id: s.id,
          name: s.name,
          icon: s.icon,
          banner: s.banner,
          desc: s.desc,
          category: s.category,
          rules: s.rules,
          created: s.created,
          count: s.users.length,
          online: s.users.filter((id) => person(get('users', id), u)?.status !== 'offline').length,
        }))
    case 'bot':
      return botAction(u, b)
    case 'try':
      return tryBot(u, b)
    case 'lookup': {
      const bot = by('bots', 'token', clean(b.token))[0]
      check(bot && bot.visibility === 'unlisted' && !bot.hidden && !bot.demo, 'Bot link unavailable.')
      return { ...botView(bot, u), token: b.token }
    }
    case 'rate': {
      check(!u.guest && [1, 2, 3, 4, 5].includes(b.stars), 'Sign up to leave a review.')
      if (b.game) check(get('games', b.game))
      else check(botBy(b.id)?.visibility === 'public' && !botBy(b.id).demo)
      const target = b.game ? 'game:' + b.game : b.id
      put('ratings', {
        id: target + ':' + u.id,
        user: u.id,
        name: u.name,
        target,
        text: clean(b.text, 400),
        stars: b.stars,
        at: Date.now(),
      })
      return
    }
    case 'game': {
      const g = get('games', b.id)
      if (b.op !== 'stop') {
        check(g && !g.removed)
        if (b.op === 'fav') u.fav = toggle(u.fav, g.id)
        if (b.op === 'start') {
          u.game = g.id
          u.since = Date.now()
          const stats = (u.play[g.id] ||= { seconds: 0, starts: 0 })
          stats.last = u.since
          stats.starts++
        }
      }
      // Include the final partial interval, even if the game was delisted mid-session.
      if (['tick', 'stop'].includes(b.op) && u.game && (!b.id || u.game === b.id)) {
        const stats = u.play[u.game],
          now = Date.now()
        const elapsed = Math.min(45, Math.max(0, Math.floor((now - stats.last) / 1000)))
        const day = Math.floor(now / 86400000)
        if (stats.day !== day) {
          stats.day = day
          stats.daily = 0
        }
        stats.daily += elapsed
        stats.seconds += elapsed
        stats.last = now
        if (b.op === 'stop') {
          delete u.game
          delete u.since
        }
      }
      put('users', u)
      if (b.op !== 'tick') invalidate(contacts(u.id))
      return
    }
    case 'scores': {
      check(get('games', b.game))
      return by('scores', 'game', b.game, "ORDER BY body->>'score' DESC LIMIT 250")
        .filter((x) => !b.friends || u.friends.includes(x.user) || x.user === u.id)
        .map((x) => ({ ...x, name: get('users', x.user)?.name || 'Former user' }))
    }
    case 'report':
      check(!u.guest, 'Sign up to report content.')
      put('reports', { from: u.id, target: clean(b.target), why: required(b.why, 500), at: Date.now() })
      return
    case 'admin': {
      check(u.owner)
      const v = get('users', b.id)
      if (b.op === 'resolve') {
        const report = get('reports', b.id)
        check(report)
        const bot = get('bots', report.target)
        if (b.hide && bot) {
          bot.hidden = true
          put('bots', bot)
        }
        del('reports', b.id)
      } else if (b.op) {
        check(v && !v.sample && !v.guest && !v.owner)
        if (b.op === 'grant') {
          v.unlimited = true
          notify(v.id, '🎁 You received unlimited bot creations from the owner!')
        }
        if (b.op === 'revoke') v.unlimited = false
        if (b.op === 'reset') v.used = 0
        put('users', v)
        invalidate(v.id)
      }
      return {
        users: rows('users', "WHERE body->>'sample' IS NULL AND body->>'guest' IS NULL").map((v) => ({
          ...person(v, u),
          ...quota(v),
          history: by('history', 'user', v.id),
        })),
        reports: rows('reports'),
      }
    }
    default:
      check(false, 'Unknown request.', 400)
  }
}
