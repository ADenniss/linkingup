import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { configure, initSchema } from './store.js'
export const dir = resolve(process.env.DATA_DIR || 'data')
mkdirSync(dir + '/files', { recursive: true, mode: 0o700 })
export const db = new DatabaseSync(dir + '/linkingup.sqlite')
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;')

configure({
  db,
  online: new Map(),
  calls: new Map(),
  limiter: new Map(),
  env: process.env,
  background: (promise) => void promise,
})
initSchema()
export function snapshot() {
  const name = dir + '/backup-' + new Date().toISOString().slice(0, 10) + '.sqlite'
  return backup(db, name).then(() => {
    for (const f of readdirSync(dir)
      .filter((f) => /^backup-\d{4}-\d\d-\d\d\.sqlite$/.test(f))
      .sort()
      .slice(0, -7))
      unlinkSync(dir + '/' + f)
  })
}
