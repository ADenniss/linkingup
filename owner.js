import './backend/local.js'
import { by, check, rows, put, transaction } from './backend/store.js'
const handle = process.argv[2]?.toLowerCase()
check(handle, 'Usage: npm run owner -- username')
transaction(() => {
  const u = by('users', 'handle', handle)[0]
  check(u && !u.guest && !u.sample, 'Register your user first.')
  check(
    !rows('users', "WHERE body->>'owner'=1").some((v) => v.id !== u.id),
    'An owner is already configured.',
  )
  u.owner = true
  put('users', u)
  console.log('Owner granted to @' + u.handle + '. Reload linkingup.')
})
