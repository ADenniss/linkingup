import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'linkingup-calls-'))
await import('../backend/local.js')
const { uid, put, get, del, runtime } = await import('../backend/store.js')
const { userDefaults, incomingCall, dismissCall, state } = await import('../backend/domain.js')
const { applicationKey, setDevicePush, pushCall, pendingAlerts } = await import('../backend/call-push.js')
const { action } = await import('../backend/actions.js')
const { checkLegacyTab, connect, disconnect, handleEvent } = await import('../backend/events.js')

function setup() {
  const create = (name) => put('users', userDefaults(name, name, 'a0', 'UTC'))
  const caller = create(uid()),
    receiver = create(uid())
  const room = put('rooms', { kind: 'dm', users: [caller.id, receiver.id] }).id
  const socket = (user) => {
    const events = []
    const ws = { user: user.id, readyState: 1, send: (raw) => events.push(JSON.parse(raw)), events }
    connect(ws)
    return { ws, emit: (data) => handleEvent(ws, JSON.stringify({ room, ...data }), user) }
  }
  const a = socket(caller),
    b = socket(receiver)
  return { a, b, caller, receiver, room }
}

test('old sockets recheck once without expiring sessions or interrupting calls', (t) => {
  const { a, b, receiver, room } = setup()
  t.after(() => {
    disconnect(a.ws)
    disconnect(b.ws)
  })
  const session = put('sessions', { user: receiver.id, until: Date.now() + 60000 })
  const closed = []
  const tab = {
    ...b.ws,
    session: session.id,
    close: (code) => closed.push(code),
    persist() {
      assert.equal(this.checkedAlerts, true)
    },
  }
  checkLegacyTab({ ...tab, checkedAlerts: true })
  checkLegacyTab({ ...tab, hidden: true })
  checkLegacyTab({ ...tab, room })
  put('sessions', { ...session, messagePush: 'enabled' })
  checkLegacyTab({ ...tab })
  put('sessions', session)
  put('users', { ...receiver, guest: true })
  checkLegacyTab({ ...tab })
  put('users', receiver)
  a.emit({ type: 'join' })
  assert.ok(incomingCall(receiver))
  checkLegacyTab({ ...tab })
  assert.deepEqual(closed, [])
  a.emit({ type: 'leave' })
  checkLegacyTab(tab)
  checkLegacyTab(tab)
  assert.deepEqual(closed, [4003])
  assert.deepEqual(get('sessions', session.id), session)
})

test('incoming calls survive a page refresh, expire on leave, and cannot answer a different call', () => {
  const { a, b, caller, receiver, room } = setup()
  a.emit({ type: 'join', video: true })
  const ring = state(receiver).incomingCall
  assert.equal(ring.id, caller.id)
  assert.equal(ring.room, room)
  assert.equal(ring.video, true)
  assert.equal(incomingCall(receiver).alert, ring.alert)
  assert.throws(() => dismissCall(caller, ring.alert))
  a.emit({ type: 'leave' })
  assert.equal(incomingCall(receiver), null)
  a.emit({ type: 'join' })
  b.emit({ type: 'join', answer: ring.alert })
  assert.equal(b.ws.events.at(-1).type, 'error')
  assert.equal(b.ws.room, undefined)
  const second = incomingCall(receiver)
  b.emit({ type: 'join', answer: second.alert })
  assert.equal(b.ws.room, room)
  assert.equal(incomingCall(receiver), null)
  disconnect(b.ws)
  assert.equal(incomingCall(receiver), null)
  disconnect(a.ws)
})

test('decline, Do Not Disturb, call settings, mute, blocking and timeout stop ringing', () => {
  const { a, b, receiver, room, caller } = setup()
  for (const change of [
    { status: 'dnd' },
    { prefs: { calls: false } },
    { muted: [room] },
    { blocked: [caller.id] },
  ]) {
    const user = put('users', { ...receiver, ...change })
    a.emit({ type: 'join' })
    assert.equal(incomingCall(user), null)
    a.emit({ type: 'leave' })
  }
  put('users', receiver)
  a.emit({ type: 'join' })
  const pending = incomingCall(receiver)
  dismissCall(receiver, pending.alert)
  assert.equal(incomingCall(receiver), null)
  a.emit({ type: 'leave' })
  a.emit({ type: 'join' })
  const expired = get('alerts', incomingCall(receiver).alert)
  expired.call.until = Date.now() - 1
  put('alerts', expired)
  assert.equal(incomingCall(receiver), null)
  disconnect(a.ws)
  disconnect(b.ws)
})

test('device push is opt-in, sends no caller data, expires with the session and removes dead endpoints', async (t) => {
  const { a, b, receiver } = setup()
  const session = put('sessions', { user: receiver.id, until: Date.now() + 90000 })
  const endpoint = 'https://fcm.googleapis.com/fcm/send/local_test_only'
  const background = []
  const old = runtime().background
  runtime().background = (promise) => background.push(promise)
  t.after(() => {
    runtime().background = old
    disconnect(a.ws)
    disconnect(b.ws)
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 410 }))
  for (const url of [
    'https://example.com/',
    'https://fcm.googleapis.com.evil.test/fcm/send/1',
    'http://fcm.googleapis.com/fcm/send/1',
    'https://fcm.googleapis.com:8080/fcm/send/1',
    'https://127.0.0.1/',
    {},
    'garbage',
  ])
    assert.throws(() => setDevicePush(session.id, url))
  const key = await applicationKey()
  assert.equal(await applicationKey(), key)
  assert.equal(Buffer.from(key, 'base64url').length, 65)
  pushCall(receiver.id)
  assert.equal(background.length, 0)
  setDevicePush(session.id, endpoint)
  assert.doesNotMatch(JSON.stringify(state(receiver)), /local_test_only|privateKey/)
  b.ws.session = session.id
  pushCall(receiver.id)
  assert.equal(background.length, 0)
  disconnect(b.ws)
  pushCall(receiver.id)
  await Promise.all(background)
  assert.equal(fetch.mock.calls.length, 1)
  const [url, init] = fetch.mock.calls[0].arguments
  assert.equal(url.href, endpoint)
  assert.equal(init.body, undefined)
  assert.equal(init.redirect, 'error')
  assert.match(init.headers.Authorization, /^vapid t=/)
  assert.ok(init.headers.Authorization.endsWith('k=' + key))
  assert.equal(get('sessions', session.id).callPush, undefined)
  setDevicePush(session.id, endpoint)
  del('sessions', session.id)
  pushCall(receiver.id)
  assert.equal(background.length, 1)
})

test('message alerts reach only eligible recipients, and reading one conversation leaves the others alone', (t) => {
  const { a, b, caller, receiver, room } = setup()
  t.after(() => {
    disconnect(a.ws)
    disconnect(b.ws)
  })
  const group = put('rooms', { kind: 'group', name: 'Party', users: [caller.id, receiver.id] })
  const notices = (socket) => socket.ws.events.filter((e) => e.type === 'notification').map((e) => e.alert)
  const first = action(caller, 'send', { room, text: 'Hello there' })
  action(caller, 'send', { room: group.id, art: 'w1', sticker: true })
  action(caller, 'send', { room: group.id, text: 'Good morning' })
  const [dm, sticker, groupAlert] = notices(b)
  assert.equal(notices(a).length, 0)
  assert.equal(dm.message, first.id)
  assert.equal(dm.sender, caller.name)
  assert.equal(dm.from, caller.id)
  assert.equal(dm.text, 'Hello there')
  assert.equal(sticker.text, 'Sent a sticker')
  assert.throws(() => action(caller, 'alerts', { id: dm.id }))
  action(receiver, 'alerts', { id: sticker.id })
  assert.ok(get('alerts', sticker.id).read)
  assert.ok(!get('alerts', dm.id).read)
  action(receiver, 'seen', { room, last: first.id })
  assert.ok(get('alerts', dm.id).read)
  assert.ok(!get('alerts', groupAlert.id).read)
  for (const change of [
    { status: 'dnd' },
    { prefs: { messages: false } },
    { muted: [group.id] },
    { blocked: [caller.id] },
  ]) {
    put('users', { ...receiver, ...change })
    action(caller, 'send', { room: group.id, text: 'Should stay quiet' })
  }
  assert.equal(notices(b).length, 3)
})

test('hidden sessions receive private, grouped pushes and recheck message access at delivery', async (t) => {
  const { a, b, caller, receiver, room } = setup()
  const session = put('sessions', { user: receiver.id, until: Date.now() + 90000 })
  const endpoint = 'https://fcm.googleapis.com/fcm/send/local_test_only'
  const background = []
  const old = runtime().background
  runtime().background = (promise) => background.push(promise)
  t.after(() => {
    runtime().background = old
    disconnect(a.ws)
    disconnect(b.ws)
  })
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
  const send = () => action(caller, 'send', { room, text: 'Personal details' })
  b.ws.session = session.id
  setDevicePush(session.id, endpoint, 'calls')
  b.emit({ type: 'visibility', hidden: true })
  send()
  assert.equal(background.length, 0)
  assert.throws(() => setDevicePush(session.id, endpoint, 'unknown'))
  setDevicePush(session.id, endpoint, 'both')
  assert.equal(get('sessions', session.id).callPush, endpoint)
  assert.equal(get('sessions', session.id).messagePush, endpoint)
  assert.equal(setDevicePush(session.id, null, 'calls'), true)
  b.emit({ type: 'visibility', hidden: false })
  send()
  assert.equal(background.length, 0)
  b.emit({ type: 'visibility', hidden: true })
  send()
  const latest = send()
  await Promise.all(background)
  assert.equal(provider.mock.calls.length, 2)
  for (const call of provider.mock.calls) {
    const [, init] = call.arguments
    assert.equal(init.body, undefined)
    assert.equal(init.headers.Topic, 'linkingup-messages')
  }
  assert.throws(() => pendingAlerts(session.id, caller))
  const result = pendingAlerts(session.id, receiver)
  assert.equal(result.messages.length, 1)
  assert.equal(result.messages[0].message, latest.id)
  assert.doesNotMatch(JSON.stringify(result), /Personal details|local_test_only/)
  assert.deepEqual(pendingAlerts(session.id, receiver).messages, [])
  for (const change of [
    { status: 'dnd' },
    { blocked: [caller.id] },
    { muted: [room] },
    { prefs: { messages: false } },
  ]) {
    send()
    assert.deepEqual(pendingAlerts(session.id, { ...receiver, ...change }).messages, [])
  }
  const removed = send()
  action(caller, 'message', { id: removed.id, op: 'delete' })
  assert.deepEqual(pendingAlerts(session.id, receiver).messages, [])
  send()
  assert.equal(setDevicePush(session.id, null, 'messages'), false)
  assert.deepEqual(pendingAlerts(session.id, receiver).messages, [])
  await Promise.all(background)
})
