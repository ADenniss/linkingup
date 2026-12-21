import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DateTime } from 'luxon'
import { rule } from '../shared.js'
process.env.DATA_DIR = mkdtempSync(tmpdir() + '/linkingup-test-')
await import('../backend/local.js')
const { get, put, quota, by, rows, transaction, uid } = await import('../backend/store.js')
const { state, userDefaults, roomFor, visibleMessages } = await import('../backend/domain.js')
const { action } = await import('../backend/actions.js')
const { seedCatalogue, syncCatalogue, games } = await import('../backend/catalog.js')
const { demo } = await import('../backend/sample.js')
seedCatalogue()
const create = (name) => put('users', userDefaults(name, name, 'a1', 'Europe/Paris')).id
const act = (id, op, data = {}) => transaction(() => action(get('users', id), op, data))
const user = (id) => state(get('users', id))
const owner = create('owner'),
  member = create('member'),
  other = create('other')
put('users', { ...get('users', owner), owner: true })
const srv = act(owner, 'server', { op: 'create', name: 'Group', public: true })
const send = (id, text, room = srv.room) => act(id, 'send', { room, text })
const bot = { name: 'Guide', rules: [rule()], visibility: 'public' }

test('local Monday reset respects DST, half-hour offsets and travel', () => {
  for (const zone of [
    'America/New_York',
    'Australia/Brisbane',
    'Australia/Adelaide',
    'Asia/Kathmandu',
    'Pacific/Auckland',
    'Europe/Paris',
  ]) {
    for (const date of ['2026-03-06', '2026-04-03', '2026-10-02', '2026-10-30']) {
      const now = DateTime.fromISO(date, { zone })
      const x = { zone }
      quota(x, +now)
      assert.equal(DateTime.fromMillis(x.reset, { zone }).toFormat('ccc HH:mm'), 'Mon 00:00')
      x.used = 3
      quota(x, x.reset - 1)
      assert.equal(x.used, 3)
      quota(x, x.reset)
      assert.equal(x.used, 0)
    }
  }
  const v = { zone: 'Pacific/Honolulu' }
  const t = Date.parse('2026-12-20T13:00:00Z')
  const first = quota(v, t).reset
  v.used = 3
  quota(v, t + 1000, 'Pacific/Auckland')
  assert.ok(v.reset >= first)
  assert.equal(v.used, 3)
})
test('private previews cannot access another guest’s rooms or real DMs', () => {
  const a = demo('UTC'),
    b = demo('UTC')
  const group = user(a.id).rooms.find((r) => r.kind === 'group')
  assert.throws(() => roomFor(b, group.id))
  assert.throws(() => act(a.id, 'conversation', { users: [owner] }))
  assert.throws(() => act(a.id, 'server', { op: 'join', id: srv.server }))
  assert.equal(user(a.id).games.length, 25)
})
test('friend request, DM, group chat, edit, search, pin, reaction and blocking', () => {
  act(owner, 'friend', { op: 'request', id: member })
  assert.deepEqual(user(member).me.incoming, [owner])
  act(member, 'friend', { op: 'accept', id: owner })
  const dm = act(owner, 'conversation', { users: [member] }).room
  assert.equal(act(member, 'conversation', { users: [owner] }).room, dm)
  assert.throws(() => send(other, 'x', dm))
  const { id } = send(owner, 'Today', dm)
  act(owner, 'message', { op: 'edit', id, text: 'Hello!' })
  assert.throws(() => act(member, 'message', { op: 'edit', id, text: 'oops' }))
  act(member, 'message', { op: 'pin', id })
  act(member, 'message', { op: 'react', id, emoji: '🔥' })
  const m = visibleMessages(get('users', member), get('rooms', dm), 0, 'hello')[0]
  assert.ok(m.pin)
  assert.deepEqual(m.reactions['🔥'], [member])
  const group = act(owner, 'conversation', { users: [member], name: 'Party', group: true }).room
  act(member, 'send', { room: group, forward: id })
  act(owner, 'friend', { op: 'block', id: member })
  assert.throws(() => send(member, 'no', dm))
  act(owner, 'friend', { op: 'unblock', id: member })
})
test('server permissions protect restricted channels, announcements and moderation', () => {
  act(member, 'server', { op: 'join', id: srv.server })
  const restricted = act(owner, 'server', {
    op: 'channel',
    id: srv.server,
    name: 'staff',
    kind: 'private',
  }).room
  const updates = act(owner, 'server', {
    op: 'channel',
    id: srv.server,
    name: 'news',
    kind: 'announcements',
  }).room
  assert.throws(() => send(member, 'hello', restricted))
  assert.throws(() => send(member, 'hi', updates))
  assert.throws(() => act(member, 'server', { id: srv.server, op: 'ban', user: owner }))
  assert.throws(() => act(other, 'server', { id: srv.server, op: 'edit', public: false }))
  act(owner, 'server', { op: 'role', id: srv.server, name: 'Artist', permissions: ['post'] })
  act(owner, 'server', { op: 'assign', id: srv.server, user: member, role: 'Artist' })
  send(member, 'New artwork', updates)
  assert.equal(
    user(member).rooms.some((r) => r.id === restricted),
    false,
  )
  act(owner, 'server', { op: 'timeout', id: srv.server, user: member, seconds: 60 })
  assert.throws(() => send(member, 'nope'))
  act(owner, 'server', { op: 'timeout', id: srv.server, user: member, seconds: 0 })
})
test('server alerts respect exact mentions, replies, subscription preferences and mutes', () => {
  const sender = create('riley')
  const recipient = create('cam')
  const { room, server } = act(sender, 'server', { op: 'create', name: 'Messages', public: true })
  act(recipient, 'server', { op: 'join', id: server })
  const messages = () => by('alerts', 'user', recipient).filter((a) => a.message)
  send(sender, 'Hi @cameron and cam@example.com', room)
  assert.equal(messages().length, 0)
  const ping = send(sender, 'Hi @Cam!', room)
  assert.equal(messages()[0].message, ping.id)
  const question = send(recipient, 'Anyone online?', room)
  const reply = act(sender, 'send', { room, text: 'Yes', reply: question.id })
  assert.equal(messages().find((m) => m.message === reply.id).kind, 'mentions')
  act(recipient, 'prefs', { mentions: false })
  send(sender, 'Hi @cam', room)
  assert.equal(messages().length, 2)
  act(recipient, 'prefs', { allServers: true })
  send(sender, 'Broadcast', room)
  assert.equal(messages().length, 3)
  act(recipient, 'mute', { id: server })
  send(sender, 'Stay quiet', room)
  assert.equal(messages().length, 3)
})
test('weekly creations, drafts, owner grants, revocation, history, edits and deletion', () => {
  const first = act(member, 'bot', bot)
  act(member, 'bot', { ...bot, visibility: 'draft' })
  const third = act(member, 'bot', bot)
  assert.throws(() => act(member, 'bot', bot), /three/)
  act(member, 'bot', { ...bot, id: first.id, name: 'Edited' })
  act(member, 'bot', { id: third.id, op: 'delete' })
  assert.throws(() => act(member, 'bot', bot), /three/)
  assert.throws(() => act(member, 'admin', { op: 'grant', id: member }))
  act(owner, 'admin', { op: 'grant', id: member })
  act(member, 'bot', bot)
  const admin = act(owner, 'admin', { op: 'revoke', id: member })
  assert.equal(admin.users.find((u) => u.id === member).history.length, 4)
  assert.throws(() => act(member, 'bot', bot), /three/)
  act(owner, 'admin', { op: 'reset', id: member })
  assert.equal(user(member).me.used, 0)
})
test('no-code bots, permissions on update, role conditions, practice mode and polls', () => {
  const id = act(member, 'bot', bot).id
  assert.throws(() => act(member, 'bot', { id, op: 'install', server: srv.server }))
  act(owner, 'bot', { id, op: 'install', server: srv.server })
  const tryIt = act(owner, 'try', { rules: bot.rules, event: 'command', text: '/hello' })
  assert.equal(tryIt.messages[0].text, 'Hello, owner! 👋')
  send(member, '/hello')
  const messages = () => by('messages', 'room', srv.room)
  assert.equal(messages().at(-1).text, 'Hello, member! 👋')
  act(member, 'bot', { ...bot, id, rules: [rule('hello', 'Welcome', 'dm')] })
  send(owner, '/hello')
  assert.equal(
    by('alerts', 'user', owner).some((a) => a.text.endsWith(' · Welcome')),
    false,
  )
  act(owner, 'bot', { id: 'poll', op: 'install', server: srv.server })
  send(owner, '/poll When?|Now|Later')
  const poll = messages().at(-1)
  assert.ok(poll.poll)
  act(member, 'message', { id: poll.id, op: 'vote', vote: 1 })
  assert.equal(get('messages', poll.id).poll.votes[member], 1)
})
test('game playtime counts the final interval once, and a delayed stop cannot close another game', () => {
  const user = create('gamer')
  const [first, second] = games()
  const play = (op, game) => act(user, 'game', { op, id: game.id })
  play('start', first)
  const v = get('users', user)
  v.play[first.id].last -= 8000
  put('users', v)
  play('stop', first)
  const seconds = get('users', user).play[first.id].seconds
  assert.ok(seconds >= 8)
  play('stop', first)
  assert.equal(get('users', user).play[first.id].seconds, seconds)
  play('start', second)
  play('stop', first)
  assert.equal(get('users', user).game, second.id)
})
test('tournament keeps the best score and rejects submissions after the host closes it', () => {
  const { id } = act(owner, 'send', { room: srv.room, game: games()[0].id, tournament: true })
  const enter = (user, options) => act(user, 'message', { op: 'contest', id, ...options })
  enter(member, {})
  enter(member, { score: 11 })
  enter(member, { score: 4 })
  assert.equal(get('messages', id).contest.players[member], 11)
  assert.throws(() => enter(member, { close: true }))
  enter(owner, { close: true })
  assert.throws(() => enter(member, { score: 22 }), /closed/)
})
test('automatically sync added, changed, removed and duplicate games, rejecting broken snapshots', () => {
  const card = (id, title) =>
    '<a class="game-card" data-slug="' +
    id +
    '" href="https://' +
    id +
    '.azzagames.com/"><h3>' +
    title +
    '</h3></a>'
  const one = card('one', 'First')
  const initial = games().length
  assert.throws(() => syncCatalogue('<h1>Offline</h1>'))
  assert.equal(games().length, initial)
  assert.equal(syncCatalogue(one + one + card('two', 'Second')).length, 2)
  assert.equal(games().length, 2)
  assert.equal(syncCatalogue(card('one', 'Updated')).length, 0)
  assert.equal(games()[0].title, 'Updated')
  assert.equal(games().length, 1)
  assert.throws(() => syncCatalogue('<div class="collection-count">3</div>' + one))
  assert.throws(() => syncCatalogue(one.replace('azzagames.com', 'example.org')))
  assert.equal(games().length, 1)
})
