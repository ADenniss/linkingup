import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { once } from 'node:events'
const live = process.argv.includes('--deployed')
const base = live ? 'https://linkingup.azzagames.com' : 'http://127.0.0.1:8792'
const keys = live
  ? JSON.parse(readFileSync('data/cloud-secrets.json'))
  : parseEnv(readFileSync('.dev.vars', 'utf8'))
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
const make = async (owner) => {
  const gate = await fetch(base + '/unlock', {
    method: 'POST',
    headers: { Origin: base },
    body: new URLSearchParams({ key: owner ? keys.OWNER_KEY : keys.TEST_KEY }),
    redirect: 'manual',
  })
  assert.equal(gate.status, 303, 'private gate did not accept access')
  let cookie = gate.headers.get('set-cookie').split(';')[0]
  async function req(path, body, expect = 200) {
    const headers = { Cookie: cookie, Origin: base, 'X-Linkingup': '1' }
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: !body || body instanceof FormData ? body : JSON.stringify(body),
    })
    if (r.status !== expect)
      throw new Error(path + ' status ' + r.status + ' ' + (await r.text()).slice(0, 160))
    if (r.headers.get('set-cookie'))
      cookie = cookie.split(';')[0] + '; ' + r.headers.get('set-cookie').split(';')[0]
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
for (const path of ['/', '/main.js', '/art/realm.webp', '/api/state', '/live']) {
  const r = await fetch(base + path)
  assert.equal(r.status, path === '/' ? 200 : 401, path)
  if (path === '/') assert.match(await r.text(), /Private preview/)
}
console.log('Guest access denied for assets, API and sockets')
const { req, ws } = await make(false)
assert.match(await req('/'), /main.js/)
await req('/api/auth', { op: 'guest', zone: 'Australia/Brisbane' })
const data = await req('/api/state')
assert.ok(data.me.guest)
const id = data.rooms.find((r) => r.kind === 'group').id
assert.ok((await req('/api/messages/' + id)).length >= 6)
const sock = await ws()
console.log('Private gate passed, loaded ' + data.games.length + ' games and connected WebSocket')
sock.terminate()
if (live) {
  await new Promise((r) => setTimeout(r, 2400))
  const synced = (await req('/api/state')).synced
  console.log('Last game sync', synced ? new Date(synced) : 'waiting')
}
if (process.argv.includes('--test-signup')) {
  const client = await make(false),
    handle = 'verify' + randomBytes(6).toString('hex'),
    password = randomBytes(16).toString('hex')
  await client.req('/api/auth', {
    op: 'signup',
    handle,
    email: handle + '@example.invalid',
    password,
    zone: 'Australia/Brisbane',
  })
  try {
    const self = (await client.req('/api/state')).me
    assert.equal(self.handle, handle)
    assert.ok(!self.owner && !self.guest)
    await client.req('/api/do/admin', {}, 403)
    await client.req('/api/auth', { op: 'login', handle, password })
    console.log('Verified a regular tester account can sign up, log in and cannot access owner controls')
  } finally {
    await client.req('/api/account', { current: password, delete: true })
    console.log('Temporary test account removed successfully')
  }
}
if (!live) {
  const id = randomBytes(4).toString('hex')
  const u = await make(true),
    v = await make(false)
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
  const user = (await u.req('/api/state')).me,
    other = (await v.req('/api/state')).me
  const adm = await u.req('/api/do/admin', {})
  assert.ok(user.owner && !other.owner && adm.users.length >= 2)
  await v.req('/api/do/admin', {}, 403)
  const room = (await u.req('/api/do/conversation', { users: [other.id] })).room
  const socket = await v.ws()
  const seen = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Missing live message')), 4000)
    socket.on('message', (m) => {
      if (JSON.parse(m).type === 'message') {
        clearTimeout(timer)
        resolve()
      }
    })
  })
  const f = new FormData()
  f.set('file', new File(['private upload'], 'message.txt', { type: 'text/plain' }))
  const file = await u.req('/api/file', f)
  await v.req('/files/' + file.id, null, 403)
  await u.req('/api/do/send', { file: file.id, room, text: 'Testing' })
  await seen
  socket.terminate()
  assert.equal(await v.req('/files/' + file.id), 'private upload')
  await req('/files/' + file.id, null, 403)
  console.log('Owner bootstrap, tester permissions, realtime messages and private file checks passed')
}
