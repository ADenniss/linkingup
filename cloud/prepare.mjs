import { randomBytes } from 'node:crypto'
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
mkdirSync('data', { recursive: true, mode: 0o700 })
const file = 'data/cloud-secrets.json',
  access = 'data/private-access.txt'
const key = () => randomBytes(24).toString('base64url')
if (!existsSync(file))
  writeFileSync(file, JSON.stringify({ OWNER_KEY: key(), TEST_KEY: key(), COOKIE_KEY: key() }), {
    flag: 'wx',
    mode: 0o600,
  })
const secrets = JSON.parse(readFileSync(file))
if (!existsSync(access))
  writeFileSync(
    access,
    [
      'linkingup · private test',
      'https://linkingup.azzagames.com/',
      '',
      'Use this owner passphrase only in your own browser. Then sign up for your personal account. The first account created using owner access becomes the site owner.',
      secrets.OWNER_KEY,
      '',
      'Share only this second passphrase with invited testers. They can register regular accounts.',
      secrets.TEST_KEY,
      '',
      'Keep this file private. Neither passphrase is your account password.',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  )
const setup = 'data/owner-access.txt'
if (!existsSync(setup))
  writeFileSync(
    setup,
    [
      'linkingup · Owner setup',
      'https://linkingup.azzagames.com/owner',
      '',
      'Sign up or log in with your own account at the address above.',
      'Check the username, confirm your account password, then enter the private owner key below.',
      '',
      secrets.OWNER_KEY,
      '',
      'This key is private. Do not share it. Only one account can claim the owner panel.',
      'For everyone else, share only https://linkingup.azzagames.com/',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  )
console.log('Owner setup instructions are in data/owner-access.txt')
