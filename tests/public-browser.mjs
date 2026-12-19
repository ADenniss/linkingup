// Public browsing check. Owner setup is tested only against a local throwaway workspace.
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve4 } from 'node:dns/promises'
import assert from 'node:assert/strict'

const live = process.argv.includes('--deployed')
const origin = live ? 'https://linkingup.azzagames.com' : 'http://127.0.0.1:8792'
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
  p.on('requestfailed', (r) => console.log(new URL(r.url()).pathname, r.failure()?.errorText))
  p.on('pageerror', (e) => errors.push(e.name))
  await p.goto(origin)
  assert.equal(new URL(p.url()).origin, origin)
  p.on('response', (r) => {
    if (r.status() >= 400) console.log(new URL(r.url()).pathname, r.status())
  })
  console.log('Loaded the public home page')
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
  console.log('Chrome loaded the public preview chat, signup form, ' + count + ' games and Bot Store.')

  await p.goto(origin + '/owner')
  await p.getByRole('button', { name: 'Create account', exact: true }).waitFor()
  await p.getByText(/private owner key in the next step/).waitFor()
  console.log('Owner setup prompts for an account and a separate key.')
  if (!live && process.argv.includes('--claim-local')) {
    const { parseEnv } = await import('node:util')
    const { OWNER_KEY } = parseEnv(readFileSync('.dev.vars', 'utf8'))
    const password = 'LOCAL-TEST-ONLY-0ac2448b',
      name = 'local_e2e_admin'
    const modal = p.locator('dialog')
    for (const [field, value] of Object.entries({
      name,
      handle: name,
      email: name + '@example.test',
      password,
    }))
      await modal.locator('[name=' + field + ']').fill(value)
    await p.getByRole('button', { name: 'Create account', exact: true }).click()
    await modal.locator('[name=current]').fill(password)
    await modal.locator('[name=ownerKey]').fill('invalid')
    await p.getByRole('button', { name: 'Claim owner access', exact: true }).click()
    await p.getByText('Check your private owner key.', { exact: true }).waitFor()
    await modal
      .locator('[name=ownerKey]')
      .fill(OWNER_KEY)
      .catch(() => {
        throw Error('Owner field missing')
      })
    await p.getByRole('button', { name: 'Claim owner access', exact: true }).click()
    await p.getByText('Bot creation access', { exact: true }).waitFor()
    console.log('Local owner claim succeeded after rejecting a wrong key')
  }
} finally {
  await browser.close()
}
