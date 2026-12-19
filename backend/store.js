import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { DateTime } from 'luxon'

// Cloud workspaces and the standalone Node service share the same data model.
const scope = new AsyncLocalStorage()
let local
export const configure = (runtime) => {
  local = runtime
}
export const scoped = (runtime, fn) => scope.run(runtime, fn)
export const runtime = () => scope.getStore() || local
export const db = {
  prepare: (sql) => runtime().db.prepare(sql),
  exec: (sql) => runtime().db.exec(sql),
}
export function scopedMap(name) {
  return new Proxy(
    {},
    {
      get(_, prop) {
        const map = runtime()[name],
          v = map[prop]
        return typeof v === 'function' ? v.bind(map) : v
      },
    },
  )
}
function tables() {
  return runtime().tables
}
export function initSchema() {
  const types = [
    'users',
    'servers',
    'rooms',
    'messages',
    'bots',
    'alerts',
    'reports',
    'files',
    'games',
    'scores',
    'ratings',
    'history',
    'sessions',
    'resets',
    'meta',
  ]
  runtime().tables = {}
  for (const type of types) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS ${type}(id TEXT PRIMARY KEY, body TEXT NOT NULL CHECK(json_valid(body)))`,
    )
    tables()[type] = {
      get: db.prepare(`SELECT body FROM ${type} WHERE id=?`),
      put: db.prepare(`INSERT INTO ${type} VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body`),
      del: db.prepare(`DELETE FROM ${type} WHERE id=?`),
    }
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS byhandle ON users(lower(body->>'handle'));
CREATE UNIQUE INDEX IF NOT EXISTS bymail ON users(lower(body->>'email'));
CREATE INDEX IF NOT EXISTS byroom ON messages(body->>'room',body->>'at');
CREATE INDEX IF NOT EXISTS byperson ON alerts(body->>'user',body->>'at');
CREATE INDEX IF NOT EXISTS byowner ON bots(body->>'owner');
CREATE INDEX IF NOT EXISTS byguild ON rooms(body->>'server');
CREATE INDEX IF NOT EXISTS bysession ON sessions(body->>'user');`)
}
export const uid = () => randomBytes(12).toString('hex')
export const hash = (s) => createHash('sha256').update(s).digest('hex')
export const get = (type, id) =>
  typeof id === 'string' ? JSON.parse(tables()[type].get.get(id)?.body || 'null') : null
export function put(type, item) {
  item.id ||= uid()
  tables()[type].put.run(item.id, JSON.stringify(item))
  return item
}
export const del = (type, id) => tables()[type].del.run(id)
export const rows = (type, filter = '', ...params) =>
  db
    .prepare(`SELECT body FROM ${type} ${filter}`)
    .all(...params)
    .map((x) => JSON.parse(x.body))
export const by = (type, key, value, order = '') => rows(type, `WHERE body->>'${key}'=? ${order}`, value)
export function transaction(fn) {
  if (runtime().transaction) return runtime().transaction(fn)
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function check(value, error = 'Permission denied', status = 403) {
  if (!value) throw Object.assign(new Error(error), { status })
  return value
}
export const clean = (s, max = 80) =>
  String(s ?? '')
    .normalize()
    .replace(/\0/g, '')
    .trim()
    .slice(0, max)
export function required(s, max = 80) {
  const a = clean(s, max)
  check(a, 'Complete all required fields.', 400)
  return a
}
export const uniq = (a) => [...new Set(a)]
export const remove = (a, x) => a.filter((v) => v !== x)
export const toggle = (a, x) => (a.includes(x) ? remove(a, x) : a.concat(x))
export const secret = async (input, salt = uid()) => {
  check(
    typeof input === 'string' && input.length >= 8 && input.length <= 256,
    'Use 8 to 256 characters for your password.',
    400,
  )
  const key = await promisify(scrypt)(input, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 ** 2 })
  return salt + ':' + key.toString('hex')
}
export async function verify(input, encoded) {
  const test = await secret(input, encoded?.split(':')[0])
  return (
    !!encoded && test.length === encoded.length && timingSafeEqual(Buffer.from(test), Buffer.from(encoded))
  )
}
export function zone(z) {
  return typeof z === 'string' && (z === 'UTC' || (DateTime.now().setZone(z).isValid && z.includes('/')))
    ? z
    : 'UTC'
}
// A quota has a fixed expiry. Travelling never moves an existing deadline forward.
export function quota(u, now = Date.now(), requested = u.zone) {
  const nextZone = zone(requested === u.zone && u.pendingZone ? u.pendingZone : requested)
  if (!u.reset || now >= u.reset) {
    const local = DateTime.fromMillis(now, { zone: nextZone })
    let next = local.startOf('week').plus({ weeks: 1 })
    if (u.reset && next.toMillis() - u.reset < 5 * 86400000) next = next.plus({ weeks: 1 })
    u.used = 0
    u.reset = next.toMillis()
    u.zone = nextZone
    delete u.pendingZone
  }
  if (nextZone !== u.zone) {
    const next = DateTime.fromMillis(now, { zone: nextZone }).startOf('week').plus({ weeks: 1 }).toMillis()
    if (next >= u.reset && next - u.reset <= 36 * 3600000) {
      u.zone = nextZone
      u.reset = next
      delete u.pendingZone
    } else u.pendingZone = nextZone
  }
  return { unlimited: !!(u.owner || u.unlimited), used: u.used, reset: u.reset, zone: u.zone }
}
