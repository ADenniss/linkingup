// Opens only the tester preview. Does not register an account or touch owner access.
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve4 } from 'node:dns/promises'
import assert from 'node:assert/strict'

const origin = 'https://linkingup.azzagames.com'
const host = new URL(origin).hostname
const args = ['--disable-gpu', '--no-first-run']
if (process.argv.includes('--fresh-dns')) {
  const [address] = await resolve4(host)
  args.push('--host-resolver-rules=MAP ' + host + ' ' + address)
}
const browser = await chromium.launch({ channel: 'chrome', headless: true, args })
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(15000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.name))
  await p.goto(origin)
  assert.equal(new URL(p.url()).origin, origin)
  await p.getByRole('heading', { name: 'Private preview' }).waitFor()
  assert.equal(await p.locator('form').getAttribute('action'), '/unlock')
  console.log('Chrome loaded the HTTPS access page')
  const { TEST_KEY } = JSON.parse(readFileSync('data/cloud-secrets.json', 'utf8'))
  await p
    .locator('input[name=key]')
    .fill(TEST_KEY)
    .catch(() => {
      throw Error('Passphrase field missing')
    })
  await p.getByRole('button', { name: 'Continue' }).click()
  await p.locator('.composer').waitFor()
  await p.getByRole('button', { name: 'Sign up', exact: true }).first().click()
  await p.getByRole('button', { name: 'Create account', exact: true }).waitFor()
  await p.getByRole('button', { name: 'Close', exact: true }).last().click()
  await p.getByRole('button', { name: 'Game Hub', exact: true }).click()
  await p.locator('.gameCard').first().waitFor()
  const count = await p.locator('.gameCard').count()
  assert.ok(count > 0)
  await p.getByRole('button', { name: 'Bot Store', exact: true }).click()
  await p.getByRole('button', { name: 'Create bot', exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Chrome loaded the protected chat, signup form, ' + count + ' games and Bot Store.')
} finally {
  await browser.close()
}
