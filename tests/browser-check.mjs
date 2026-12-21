import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
const temp = mkdtempSync(tmpdir() + '/linkingup-browser-')
const env = {
  ...process.env,
  OFFLINE: '1',
  DATA_DIR: temp,
  PORT: '0',
  PUBLIC_URL: '',
  HOST: '127.0.0.1',
  ICE_SERVERS: '[]',
}
const server = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
const [ready] = await once(server.stdout, 'data')
const base = ready.toString().trim().split(' ').at(-1)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-gpu',
    '--no-first-run',
  ],
})
const errs = []
async function page(width = 1440, height = 900) {
  const p = await browser.newPage({ viewport: { width, height } })
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => {
    errs.push(e)
    console.error(e.stack)
  })
  p.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('401')) console.log(e.text())
  })
  await p.goto(base)
  await p.waitForSelector('.composer')
  await p.evaluate(() => document.fonts.ready)
  return p
}
const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
const click = async (p, n) => await button(p, n).click()
async function shot(p, name) {
  await p.waitForTimeout(400)
  await p.screenshot({ path: temp + '/' + name + '.png', timeout: 30000 })
}
async function register(p, name) {
  await click(p, 'Sign up')
  const modal = p.locator('dialog')
  await modal.locator('[name=name]').fill(name)
  await modal.locator('[name=email]').fill(name + '@example.test')
  await modal.locator('[name=handle]').fill(name)
  await modal.locator('[name=password]').fill('Sample-user-46!')
  await click(p, 'Create account')
  await p.getByText('Find friends on linkingup', { exact: true }).waitFor()
  await click(p, 'Not now')
  await p.locator('.notificationPrompt').waitFor({ state: 'hidden' })
}
const see = async (p, txt) => p.getByText(txt, { exact: true }).first().waitFor()
const send = async (p, txt) => {
  await p.locator('.composer textarea').fill(txt)
  await p.locator('.composer textarea').press('Enter')
}
let p, q
try {
  p = await page()
  await shot(p, 'desktop')
  await p.setViewportSize({ width: 1280, height: 720 })
  await shot(p, 'laptop')
  await p.setViewportSize({ width: 390, height: 844 })
  await shot(p, 'mobile')
  assert.equal(await p.locator('.details').count(), 0)
  await click(p, 'Open navigation')
  await click(p, 'Game Hub')
  await see(p, 'Block World')
  await shot(p, 'games')
  if (process.env.CHECK_GAME === '1') {
    const card = p.locator('.gameCard').filter({ hasText: 'Chess' })
    await card.first().click()
    await click(p.locator('dialog'), 'Play now')
    await p.waitForTimeout(4000)
    const game = p.frames().find((f) => f.url().includes('chess.azzagames.com'))
    console.log('Game frame:', game?.url(), (await game?.locator('body').innerText())?.slice(0, 100))
    await shot(p, 'play')
    await click(p, 'Close game')
  }
  await p.setViewportSize({ width: 1360, height: 880 })
  await click(p, 'Bot Store')
  await click(p, 'Create bot')
  await p.getByPlaceholder('Your bot name').fill('Sandbox')
  await click(p, 'Test')
  await see(p, 'Hello, Alex! 👋')
  await click(p, 'Save bot')
  await see(p, 'Sandbox')
  await click(p, 'Messages')
  await p.locator('.direct').first().click()
  await send(p, 'Hello preview')
  await see(p, 'Hello preview')
  console.log('Preview, mobile and bot builder passed. Screenshots at ' + temp)
  q = await page(1200, 800)
  await register(p, 'Taylor')
  await register(q, 'Jordan')
  execFileSync(process.execPath, ['owner.js', 'taylor'], { env })
  await p.reload()
  await click(p, 'Owner panel')
  await click(p, 'Grant unlimited')
  await see(p, 'Remove unlimited')
  await click(q, 'Bot Store')
  await see(q, 'Unlimited bot creations')
  await click(q, 'Messages')
  await click(p, 'Messages')
  await click(p, 'Add friend')
  await p.getByPlaceholder('Find someone by username').fill('jordan')
  await p.locator('.personrow .primary').click()
  await click(q, 'Pending')
  await click(q, 'Accept')
  await p.locator('.personrow [title=Message]').click()
  await send(p, 'Real time test')
  const banner = q.locator('.messageBanner')
  await banner.getByText('Real time test').waitFor()
  assert.equal(await banner.locator('b').innerText(), 'Taylor')
  assert.equal(await p.locator('.messageBanner').count(), 0)
  await shot(q, 'message-alert')
  await banner.getByText('Real time test').click()
  await q.locator('.message.jumpTarget').getByText('Real time test').waitFor()
  assert.match(q.url(), /message=/)
  await banner.waitFor({ state: 'hidden' })
  await send(q, 'Reply from Jordan')
  await p.locator('.messageBanner').getByText('Reply from Jordan').waitFor()
  await click(p, 'Dismiss notification')
  await p.locator('.messageBanner').waitFor({ state: 'hidden' })
  await p.locator('.message').getByText('Reply from Jordan').waitFor()
  await p.locator('.message').last().hover()
  await p.locator('.message').last().getByLabel('React', { exact: true }).click()
  await click(p, '🔥')
  await q.locator('.reactions').waitFor()
  await p
    .locator('.composerWrap input[type=file]')
    .setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('a file') })
  await see(p, 'Attached · note.txt')
  await click(p, 'Send message')
  await q.locator('.download').waitFor()
  await banner.getByText('Shared a file').waitFor()
  await click(q, 'Dismiss notification')
  console.log('Registration, owner grants, friends, messaging, reactions and files passed')
  await click(p, 'Start video call')
  await click(q, 'Answer')
  await p.waitForFunction(
    () =>
      document.querySelectorAll('.callTile video').length === 2 &&
      document.querySelectorAll('.callTile video')[1]?.videoWidth > 0,
  )
  await q.waitForFunction(
    () =>
      document.querySelectorAll('.callTile video').length === 2 &&
      document.querySelectorAll('.callTile video')[1]?.videoWidth > 0,
  )
  await click(p, 'Toggle microphone')
  await click(p, 'Share screen')
  await button(p, 'Disconnect').waitFor()
  await q.getByRole('button', { name: 'Toggle call size' }).click()
  await q.getByText('View profile').first().click()
  await see(q, 'Join call to watch stream')
  await click(q, 'Close')
  await click(p, 'Toggle camera')
  await click(p, 'Disconnect')
  await click(q, 'Disconnect')
  console.log('Two-way WebRTC camera stream with simulated devices passed')
  await click(p, 'Add a server')
  await p.locator('dialog [name=name]').fill('Moongate')
  await p.getByRole('switch').check()
  await click(p, 'Create server')
  await see(p, 'Moongate')
  await click(q, 'Discover servers')
  await q.getByText('Moongate', { exact: true }).click()
  await click(q, 'Join server')
  await see(q, 'Moongate')
  await click(p, 'Bot Store')
  await p.locator('.botCard').filter({ hasText: 'Quick Poll' }).getByText('Add to server').click()
  await click(p, 'Install')
  await click(p, 'Moongate')
  await send(q, '/poll Friday?|Yes|No')
  await p.locator('.poll').first().click()
  await q.getByText('Yes1', { exact: true }).first().waitFor()
  await p.reload()
  await p.locator('.poll').first().waitFor()
  await click(p, 'Game Hub')
  await p.locator('.gameCard').filter({ hasText: 'Meteor Dodge' }).locator('h3').click()
  await p.getByText('Leaderboards & tournaments', { exact: true }).click()
  await click(p, 'Invite to a tournament')
  await p.locator('dialog .notice').filter({ hasText: 'general' }).first().click()
  await click(q, 'Join tournament')
  await see(q, 'Submit score')
  await click(p, 'Moongate')
  await click(p, 'Finish')
  await p.locator('dialog .primary').click()
  await see(q, 'Final results')
  console.log('Public server, bot installation, live voting and reload passed')
  assert.equal(errs.length, 0)
} catch (e) {
  for (const [i, v] of [p, q].entries())
    if (v) {
      console.log(i, (await v.locator('body').innerText()).slice(-550))
      await shot(v, 'failure' + i)
    }
  throw e
} finally {
  await browser.close()
  server.kill()
}
