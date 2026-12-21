// Run with --home <path to azzagames/home> to preview the launcher against
// the live messenger, or --deployed to check the published homepage.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const home = 'https://azzagames.com/'
const chat = 'https://linkingup.azzagames.com/'
const source = process.argv.indexOf('--home')
const live = process.argv.includes('--deployed')
assert.ok(live !== (source !== -1), 'Choose --home <directory> or --deployed')
const shots = mkdtempSync(join(tmpdir(), 'azza-chat-'))
console.log('Screenshots saved under', shots)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let requests = 0
  page.on('request', (req) => {
    if (req.url().startsWith(chat)) requests++
  })
  if (!live) {
    const directory = resolve(process.argv[source + 1])
    await page.route(home + '**', (route) => {
      const path = new URL(route.request().url()).pathname.slice(1) || 'index.html'
      if (!['index.html', 'styles.css', 'script.js', 'favicon.svg'].includes(path)) return route.abort()
      return route.fulfill({ path: join(directory, path) })
    })
  }
  await page.goto(home)
  const card = page.getByRole('link', { name: 'Open linkingup messages' })
  await card.waitFor()
  assert.equal(await card.getAttribute('href'), chat)
  const games = page.locator('#game-grid .game-card')
  const count = await games.count()
  assert.equal(count, parseInt(await page.locator('.collection-count').innerText(), 10))
  assert.equal(await page.locator('iframe').count(), 0)

  for (const [width, height] of [
    [1440, 900],
    [768, 900],
    [390, 844],
    [320, 700],
  ]) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light', reducedMotion: 'reduce' })
    if (width <= 390) await page.reload()
    await card.waitFor()
    assert.ok(
      await page.evaluate(() => {
        const brand = document.querySelector('.brand-copy strong')
        return getComputedStyle(brand).color === getComputedStyle(document.body).color
      }),
    )
    const bounds = await card.boundingBox()
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: join(shots, 'home-' + width + '.png') })
    if (width === 768 || width === 320) continue
    if (width === 1440) assert.equal(requests, 0)
    const panel = page.getByRole('dialog', { name: 'linkingup messages' })
    if (width === 1440) {
      await card.focus()
      await page.keyboard.press('Enter')
    } else await card.click()
    await panel.waitFor()
    assert.equal(await panel.locator('iframe').getAttribute('src'), chat + 'embed')
    assert.equal(await panel.getByRole('link').getAttribute('href'), chat)
    const frame = page.frameLocator('#linkingup-panel iframe')
    await frame.locator('.composer textarea').waitFor()
    await frame.getByRole('heading', { name: 'Pixel Lounge' }).waitFor()
    await frame.getByText('I’m hopping on now, save me a spot!', { exact: true }).last().waitFor()
    await frame
      .locator('.message')
      .first()
      .evaluate(async () => {
        await document.fonts.ready
        await Promise.all([...document.images].map((img) => img.decode()))
      })
    assert.equal(page.url(), home + '?messages=1')
    await frame.locator('.composer textarea').fill('Draft check')
    await frame.locator('.composer textarea').fill('')
    await page.screenshot({ path: join(shots, 'chat-' + width + '.png') })
    await panel.getByRole('button', { name: 'Back to games' }).click()
    await page.locator('#linkingup-panel iframe').waitFor({ state: 'detached' })
    assert.equal(await games.count(), count)
    assert.ok(await card.evaluate((node) => node === document.activeElement))
    console.log('Chat opened and closed in place at width', width)
  }
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.selectOption('#sort-order', 'title')
  await page.selectOption('#author-filter', 'Aaron')
  const titles = await games.locator('h3').allTextContents()
  const sort = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
  assert.deepEqual(titles, [...titles].sort(sort.compare))
  const filtered = page.locator('.game-card:visible')
  assert.ok((await filtered.count()) > 0 && (await filtered.count()) < count)
  assert.ok(await filtered.evaluateAll((nodes) => nodes.every((n) => n.dataset.author === 'Aaron')))
  const filteredUrl = page.url()
  await page.goBack()
  assert.equal(await page.inputValue('#sort-order'), 'title')
  assert.equal(await page.inputValue('#author-filter'), '')
  await page.goBack()
  assert.equal(await page.inputValue('#sort-order'), 'updated')
  await page.goForward()
  await page.goForward()
  assert.equal(page.url(), filteredUrl)
  await card.click()
  await page.getByRole('dialog').waitFor()
  await page.goBack()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(page.url(), filteredUrl)
  await page.goForward()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.inputValue('#sort-order'), 'title')
  assert.equal(await page.inputValue('#author-filter'), 'Aaron')
  assert.equal(await page.locator('iframe').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Verified game counts, sort, author filter, keyboard opening, Escape and focus restoration.')
} finally {
  await browser.close()
}
