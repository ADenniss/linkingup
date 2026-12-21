// Exercise the real cross-origin iframe and joint browser history without a
// network connection to either public site.
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import { demo } from '../backend/sample.js'
import { state, visibleMessages } from '../backend/domain.js'
import { seedCatalogue } from '../backend/catalog.js'

assert.ok(process.argv[2], 'Pass the path to the Azza Games home directory')
const root = resolve(process.argv[2])
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'linkingup-embed-'))
await import('../backend/local.js')
seedCatalogue()
const guest = demo('UTC')
const data = state(guest)
const origin = 'https://azzagames.com/'
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage()
p.setDefaultTimeout(5000)
const errors = []
p.on('pageerror', (error) => errors.push(error.message))
try {
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'azzagames.com')
      return route.fulfill({ path: join(root, url.pathname === '/' ? 'index.html' : url.pathname) })
    if (url.hostname !== 'linkingup.azzagames.com') return route.abort()
    if (url.pathname === '/api/state') return route.fulfill({ json: data })
    if (url.pathname.startsWith('/api/messages/')) {
      const room = data.rooms.find((r) => r.id === url.pathname.split('/').pop())
      return route.fulfill({ json: visibleMessages(guest, room) })
    }
    if (url.pathname.startsWith('/api/do/')) return route.fulfill({ json: [] })
    return route.fulfill({ path: join('dist', url.pathname === '/embed' ? 'index.html' : url.pathname) })
  })
  await p.routeWebSocket('**/live', () => {})
  const card = p.locator('.linkingup-card')
  const panel = p.locator('#linkingup-panel')
  const inside = p.frameLocator('#linkingup-panel iframe')
  const chat = inside.locator('.composer')
  const games = inside.locator('.gameCard').first()
  const closed = async () => {
    await panel.waitFor({ state: 'hidden' })
    assert.equal(await p.locator('iframe').count(), 0)
    assert.equal(p.url(), origin + '?sort=title#by:Aaron')
    assert.equal(await p.inputValue('#author-filter'), 'Aaron')
    assert.equal(await p.inputValue('#sort-order'), 'title')
  }
  await p.goto(origin)
  await p.selectOption('#sort-order', 'title')
  await p.selectOption('#author-filter', 'Aaron')
  await p.goBack()
  assert.equal(await p.inputValue('#author-filter'), '')
  await p.goBack()
  assert.equal(await p.inputValue('#sort-order'), 'updated')
  await p.goForward()
  await p.goForward()
  await closed()
  await card.click()
  await chat.waitFor()
  await p.goBack()
  await closed()
  await p.goForward()
  await chat.waitFor()
  await inside.getByRole('button', { name: 'Game Hub', exact: true }).click()
  await games.waitFor()
  await p.evaluate(() => history.back())
  await chat.waitFor()
  await p.evaluate(() => history.forward())
  await games.waitFor()
  await inside.getByRole('button', { name: 'Settings', exact: true }).click()
  await inside.locator('dialog.settings').waitFor()
  await panel.getByText('Back to games').click()
  await closed()
  await p.goBack()
  assert.equal(await p.inputValue('#author-filter'), '')
  await p.goForward()
  await closed()
  await p.goForward()
  await chat.waitFor()
  await p.keyboard.press('Escape')
  await closed()
  await p.goto(origin + '?sort=title&messages=1#by:Aaron')
  await chat.waitFor()
  await panel.getByText('Back to games').click()
  await closed()
  // A signed-in visitor must grant permission in a top-level tab.
  data.me.guest = false
  await card.click()
  const prompt = inside.locator('.notificationPrompt')
  await prompt.waitFor()
  const setup = prompt.getByRole('link', { name: /Open linkingup/ })
  assert.equal(await setup.evaluate((link) => link.href), 'https://linkingup.azzagames.com/')
  assert.equal(await setup.getAttribute('target'), '_blank')
  await prompt.getByRole('button', { name: 'Not now' }).click()
  await panel.getByText('Back to games').click()
  await closed()
  await card.click()
  await chat.waitFor()
  assert.equal(await prompt.count(), 0)
  assert.deepEqual(errors, [])
  console.log('Sort, filter, launcher, nested iframe history, explicit close, Escape and direct links passed')
} catch (e) {
  console.log(
    p.frames().map((frame) => frame.url()),
    errors,
  )
  throw e
} finally {
  await browser.close()
}
