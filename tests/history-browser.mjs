// Run against an isolated local database, with no production accounts or calls.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'

const temp = mkdtempSync(join(tmpdir(), 'linkingup-history-'))
// Stub provider requests in the isolated server. Chrome delivers the empty
// wake-up below, exercising the service worker without using a push service.
const offline = `globalThis.fetch = async () => new Response(null, { status: 201 })`
const server = spawn(
  process.execPath,
  ['--import', 'data:text/javascript,' + encodeURIComponent(offline), 'server.js'],
  {
    env: {
      ...process.env,
      OFFLINE: '1',
      DATA_DIR: temp,
      PORT: '0',
      PUBLIC_URL: '',
      HOST: '127.0.0.1',
      ICE_SERVERS: '[]',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
const [line] = await once(server.stdout, 'data')
const base = line.toString().trim().split(' ').at(-1)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const errors = []
const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
const click = (p, name) => button(p, name).click()
const shown = (p, selector) => p.locator(selector).first().waitFor()
const hidden = (p, selector) => p.locator(selector).first().waitFor({ state: 'hidden' })
async function page() {
  const p = await browser.newPage({ viewport: { width: 1392, height: 880 } })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  await p.goto(base)
  await shown(p, '.composer textarea')
  return p
}
async function signup(p, name) {
  await click(p, 'Sign up')
  for (const [field, value] of Object.entries({
    name,
    handle: name,
    email: name + '@example.test',
    password: 'Temporary-account-78',
  }))
    await p.locator('dialog [name=' + field + ']').fill(value)
  await click(p, 'Create account')
  await p.getByPlaceholder('Find someone by username').waitFor()
}
async function login(p, name) {
  await click(p, 'Log in')
  await p.locator('dialog [name=handle]').fill(name)
  await p.locator('dialog [name=password]').fill('Temporary-account-78')
  await click(p.locator('dialog'), 'Log in')
  await p.getByPlaceholder('Find someone by username').waitFor()
}
const dialog = (p, title) => p.locator('dialog h2').filter({ hasText: title }).first().waitFor()
const chosen = (p, title) => p.locator('button.chosen').filter({ hasText: title }).first().waitFor()
const length = (p) => p.evaluate(() => history.length)
async function returningSession() {
  // Start with a valid session cookie, as if the person signed in before the update.
  const context = await browser.newContext()
  const tab = await context.newPage()
  tab.setDefaultTimeout(6500)
  const auth = await tab.request.post(base + '/api/auth', {
    headers: { 'X-Linkingup': '1', Origin: base },
    data: { op: 'login', handle: 'alexis', password: 'Temporary-account-78', zone: 'UTC' },
  })
  assert.ok(auth.ok())
  // Change site permission without a focus event, navigation or socket restart.
  const open = await context.newPage()
  open.setDefaultTimeout(6000)
  await context.grantPermissions(['notifications'], { origin: base })
  await open.goto(base)
  const field = open.getByPlaceholder('Find someone by username')
  await field.fill('unfinished search')
  const started = await open.evaluate(() => performance.timeOrigin)
  assert.equal(await open.locator('.notificationPrompt').count(), 0)
  await context.clearPermissions()
  await shown(open, '.notificationPrompt')
  assert.equal(await field.inputValue(), 'unfinished search')
  assert.equal(await open.evaluate(() => performance.timeOrigin), started)
  await open.close()
  console.log('A permission change prompted in the same open page without losing input')

  await tab.addInitScript(() => {
    window.permission = 'default'
    window.hiddenTab = true
    window.permissionRequests = 0
    Object.defineProperty(document, 'hidden', { get: () => window.hiddenTab })
    Object.defineProperty(Notification, 'permission', { get: () => window.permission })
    Notification.requestPermission = () => window.permissionRequests++
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args)
        window.currentSocket = this
      }
    }
  })
  await tab.goto(base)
  await shown(tab, '.pageTop')
  const selector = 'dialog.notificationPrompt'
  const firstUrl = tab.url()
  assert.equal(await tab.locator(selector).count(), 0)
  await tab.evaluate(() => {
    window.hiddenTab = false
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await shown(tab, selector)
  const permission = (value, event) =>
    tab.evaluate(
      ([value, event]) => {
        window.permission = value
        window.dispatchEvent(new Event(event))
      },
      [value, event],
    )
  await permission('granted', 'focus')
  await hidden(tab, selector)
  await permission('default', 'focus')
  await shown(tab, selector)
  await permission('denied', 'pageshow')
  await hidden(tab, selector)
  await permission('default', 'pageshow')
  await shown(tab, selector)
  await permission('denied', 'focus')
  await hidden(tab, selector)
  // The local fallback also works without a browser permissions event.
  await tab.evaluate(() => {
    window.permission = 'default'
    window.previousSocket = window.currentSocket
  })
  await tab.locator(selector).waitFor({ timeout: 18000 })
  assert.equal(await tab.evaluate(() => window.currentSocket === window.previousSocket), true)
  await permission('denied', 'focus')
  await hidden(tab, selector)
  await tab.evaluate(() => window.currentSocket.close())
  await shown(tab, '.offline')
  await tab.evaluate(() => {
    window.permission = 'default'
  })
  await hidden(tab, '.offline')
  await shown(tab, selector)
  await click(tab, 'Not now')
  await permission('default', 'focus')
  await permission('default', 'pageshow')
  await hidden(tab, selector)
  assert.equal(await tab.evaluate(() => window.permissionRequests), 0)
  assert.equal(tab.url(), firstUrl)
  await context.close()
  console.log('Existing session, visibility, focus, page restore, reconnect and dismissal passed')
}
let p, q
try {
  p = await page()
  const pixel = p.url()
  await p.locator('.composer textarea').fill('draft stays private')
  const initial = await length(p)
  await p.locator('.direct.selected').click()
  assert.equal(await length(p), initial)
  await p.locator('.direct').nth(1).click()
  const other = p.url()
  assert.notEqual(other, pixel)
  await p.goBack()
  await p.getByRole('heading', { name: 'Pixel Lounge' }).waitFor()
  assert.equal(await p.locator('.composer textarea').inputValue(), 'draft stays private')
  await p.goForward()
  assert.equal(p.url(), other)
  await p.goBack()
  await click(p, 'Search conversation')
  await p.locator('dialog input').fill('island')
  await p.locator('.result').first().getByText('Go to conversation').click()
  await hidden(p, 'dialog')
  assert.match(p.url(), /message=/)
  await p.goBack()
  await dialog(p, 'Search conversation')
  assert.equal(await p.locator('dialog input').inputValue(), 'island')
  assert.doesNotMatch(
    await p.evaluate(() => location.href + JSON.stringify(history.state)),
    /island|draft stays private/,
  )
  await p.keyboard.press('Escape')
  await hidden(p, 'dialog')
  assert.equal(p.url(), pixel)
  await click(p, 'Toggle details')
  await hidden(p, '.details')
  await p.goBack()
  await shown(p, '.details')
  await click(p, 'View all')
  await p.locator('dialog .thumb').first().click()
  await shown(p, 'dialog.viewer')
  await p.goBack()
  await dialog(p, 'Shared media')
  await p.goForward()
  await shown(p, 'dialog.viewer')
  await click(p, 'Close')
  await hidden(p, 'dialog')
  assert.equal(p.url(), pixel)
  await p.locator('.message').last().hover()
  await click(p.locator('.message').last(), 'Message options')
  await click(p.locator('dialog'), 'React')
  await p.goBack()
  await dialog(p, 'Message options')
  await click(p.locator('dialog'), 'Reply')
  await shown(p, '.respond')
  await p.goBack()
  await hidden(p, '.respond')
  await p.goForward()
  await shown(p, '.respond')
  await click(p, 'Cancel')
  await click(p, 'Emoji')
  await click(p.locator('.picker'), 'Stickers')
  await p.goBack()
  await shown(p, '.emojiGrid')
  await p.goBack()
  await hidden(p, '.picker')
  console.log('Rooms, private drafts, message jumps, nested media, message actions and picker passed')

  await p.locator('.sideNav').getByText('Friends').click()
  await click(p, 'Pending')
  await click(p, 'Online')
  await p.goBack()
  await chosen(p, 'Pending')
  await click(p, 'Settings')
  await click(p.locator('dialog'), 'Privacy')
  await click(p.locator('dialog'), 'Appearance')
  await p.goBack()
  await p.locator('dialog h3').filter({ hasText: 'Privacy' }).waitFor()
  await p.goForward()
  await p.reload()
  await p.locator('dialog h3').filter({ hasText: 'Appearance' }).waitFor()
  await click(p, 'Close')
  await hidden(p, 'dialog')
  await chosen(p, 'Pending')
  await p.goBack()
  await chosen(p, 'All')
  await p.goForward()
  await chosen(p, 'Pending')
  await click(p, 'Azza Games')
  await p.getByText('game-night', { exact: true }).click()
  await click(p, 'Server details')
  await click(p.locator('dialog'), 'Members')
  await p.locator('dialog .personrow button').first().click()
  await p.goBack()
  await chosen(p, 'Members')
  await click(p, 'Close')
  await p.goBack()
  await p.locator('.chatHead h2').filter({ hasText: 'general' }).waitFor()
  await click(p, 'Add a server')
  await click(p, 'Join')
  await p.goBack()
  await chosen(p, 'Create')
  await p.goBack()
  await hidden(p, 'dialog')
  await click(p, 'Game Hub')
  await click(p, 'Multiplayer')
  const filter = p.getByPlaceholder('Game, genre or creator')
  const beforeTyping = await length(p)
  await filter.pressSequentially('block')
  assert.equal(await length(p), beforeTyping + 1)
  assert.doesNotMatch(p.url(), /block/)
  await p.goBack()
  assert.equal(await filter.inputValue(), '')
  await p.goForward()
  await p.waitForFunction(() => document.querySelector('.workspace input')?.value === 'block')
  await click(p, 'Details')
  await click(p.locator('dialog'), 'Invite friends')
  await p.goBack()
  await dialog(p, 'Block World')
  await p.goBack()
  await hidden(p, 'dialog')
  await chosen(p, 'Multiplayer')
  assert.equal(await p.getByPlaceholder('Game, genre or creator').inputValue(), 'block')
  await click(p, 'All games')
  await filter.fill('')
  const offset = await p.locator('.workspace .scroll').evaluate((el) => ((el.scrollTop = 310), el.scrollTop))
  assert.ok(offset > 0)
  await click(p, 'Bot Store')
  await p.goBack()
  await p.waitForFunction((y) => document.querySelector('.workspace .scroll')?.scrollTop === y, offset)
  await p.goForward()
  await click(p, 'Popular')
  await click(p, 'Create bot')
  await p.getByPlaceholder('Your bot name').fill('Not saved')
  await p.goBack()
  await chosen(p, 'Popular')
  await p.goForward()
  assert.equal(await p.getByPlaceholder('Your bot name').inputValue(), 'Not saved')
  await click(p, 'Discover servers')
  await p.locator('.workspace select').selectOption('Music')
  await click(p, 'Newest')
  await p.goBack()
  await chosen(p, 'Popular')
  assert.equal(await p.locator('.workspace select').inputValue(), 'Music')
  await p.goBack()
  assert.equal(await p.locator('.workspace select').inputValue(), '')
  await click(p, 'Sign up')
  await p.locator('.authChange').click()
  await click(p, 'Forgot password?')
  await p.goBack()
  await dialog(p, 'Log in')
  await click(p, 'Close')
  await hidden(p, 'dialog')
  await p.setViewportSize({ width: 390, height: 844 })
  await click(p, 'Open navigation')
  await p.goBack()
  await hidden(p, '.drawer')
  await p.goForward()
  await shown(p, '.drawer')
  await click(p, 'Messages')
  await p.goBack()
  await p.getByText('Find your community').waitFor()
  await hidden(p, '.drawer')
  console.log('Pages, settings reload, server channels, game details, bots, auth and mobile drawer passed')

  await p.setViewportSize({ width: 1280, height: 840 })
  await p.goto(base + '/#/owner')
  await shown(p, '.composer')
  assert.doesNotMatch(p.url(), /owner/)
  await p.goto(base + '/#/chat/not-a-member')
  await shown(p, '.composer')
  assert.doesNotMatch(p.url(), /not-a-member/)
  // Exercise a deep link to a message outside the latest 80-message batch.
  const roomId = new URL(pixel).hash.split('/').pop()
  const db = new DatabaseSync(join(temp, 'linkingup.sqlite'))
  const insert = db.prepare('INSERT INTO messages(id,body) VALUES (?,?)')
  for (let i = 0; i < 85; i++) {
    const id = 'old' + i
    insert.run(
      id,
      JSON.stringify({
        id,
        room: roomId,
        from: 'sample2',
        text: 'Archive ' + i,
        at: Date.now() - 172800000 + i,
        reactions: {},
      }),
    )
  }
  db.close()
  await p.goto(pixel + '?message=old1')
  await p.locator('.message.jumpTarget').filter({ hasText: 'Archive 1' }).waitFor()
  await click(p, 'Jump to latest messages')
  await hidden(p, '#msgold1')
  await p.goBack()
  await shown(p, '#msgold1')
  await p.goto(base + '/#reset/temporarycode')
  await dialog(p, 'Reset password')
  assert.doesNotMatch(await p.evaluate(() => location.href + JSON.stringify(history.state)), /temporarycode/)
  await click(p, 'Close')
  await hidden(p, 'dialog')
  q = await page()
  // Test an initial opt-in and a real logout/login using an offline subscription.
  await p.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => localStorage.testPermission || 'default' })
    Notification.requestPermission = async () => {
      if (!navigator.userActivation.isActive) throw Error('Missing user activation')
      localStorage.testRequests = String(Number(localStorage.testRequests || 0) + 1)
      return (localStorage.testPermission = 'granted')
    }
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/local_only' }
    PushManager.prototype.subscribe = async () => subscription
    PushManager.prototype.getSubscription = async () => subscription
  })
  assert.equal(await p.locator('.notificationPrompt').count(), 0)
  await signup(p, 'Alexis')
  await dialog(p, 'Allow notifications?')
  assert.equal(await p.evaluate(() => localStorage.testRequests), undefined)
  await p.screenshot({ path: join(temp, 'first-login.png') })
  await click(p, 'Allow notifications')
  await hidden(p, '.notificationPrompt')
  const device = async (page) =>
    page.evaluate(async () => {
      const { callPush, messagePush } = await (await fetch('/api/state')).json()
      return { callPush, messagePush }
    })
  assert.deepEqual(await device(p), { callPush: true, messagePush: true })
  await click(p, 'Settings')
  await click(p.locator('dialog'), 'Notifications')
  const calls = p.getByRole('switch', { name: /Call alerts on this device/ })
  assert.ok(await calls.isChecked())
  await calls.click()
  await p.waitForFunction((el) => !el.checked && !el.disabled, await calls.elementHandle())
  await click(p, 'Log out')
  await shown(p, '.composer textarea')
  const restored = p.waitForResponse(
    (res) => res.url() === base + '/api/call-alerts' && res.request().method() === 'POST',
  )
  await login(p, 'alexis')
  assert.ok((await restored).ok())
  assert.deepEqual(await device(p), { callPush: false, messagePush: true })
  assert.equal(await p.evaluate(() => localStorage.testRequests), '1')
  assert.equal(await p.locator('.notificationPrompt').count(), 0)
  await signup(q, 'Cameron')
  await dialog(q, 'Allow notifications?')
  await q.setViewportSize({ width: 360, height: 720 })
  await q.screenshot({ path: join(temp, 'first-login-mobile.png') })
  await click(q, 'Not now')
  await q.reload()
  await q.getByPlaceholder('Find someone by username').waitFor()
  assert.equal(await q.locator('.notificationPrompt').count(), 0)
  assert.deepEqual(await device(q), { callPush: false, messagePush: false })
  await q.setViewportSize({ width: 1392, height: 880 })
  const otherBrowser = await page()
  await otherBrowser.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => localStorage.testPermission || 'default' })
    Notification.requestPermission = async () => (localStorage.testPermission = 'denied')
  })
  await login(otherBrowser, 'alexis')
  await click(otherBrowser, 'Allow notifications')
  await hidden(otherBrowser, '.notificationPrompt')
  assert.deepEqual(await device(otherBrowser), { callPush: false, messagePush: false })
  await otherBrowser.reload()
  await shown(otherBrowser, '.pageTop')
  assert.equal(await otherBrowser.locator('.notificationPrompt').count(), 0)
  await otherBrowser.close()
  await returningSession()
  console.log('First login, permission gesture, individual settings, re-login and Not now passed', temp)
  await p.getByPlaceholder('Find someone by username').fill('cameron')
  await p.locator('.personrow .primary').click()
  await click(q, 'Pending')
  await click(q, 'Accept')
  await p.locator('.personrow [title=Message]').click()
  await button(p, 'Start voice call').waitFor()
  await click(q, 'Settings')
  await click(q.locator('dialog'), 'Notifications')
  const settings = q.url()
  await click(p, 'Start voice call')
  await q.getByRole('alertdialog').waitFor()
  assert.equal(q.url(), settings)
  await q.screenshot({ path: join(temp, 'ring.png') })
  await click(q, 'Decline')
  await hidden(q, '.incomingCall')
  await shown(q, 'dialog.settings')
  assert.equal(q.url(), settings)
  await click(p, 'Disconnect')
  await click(p, 'Start video call')
  await q.getByRole('alertdialog').waitFor()
  await q.reload()
  await q.getByRole('alertdialog').waitFor()
  await q.setViewportSize({ width: 390, height: 844 })
  await q.screenshot({ path: join(temp, 'phone.png') })
  await click(q, 'Answer')
  await shown(q, 'dialog.call')
  await q.goBack()
  await shown(q, '.call.mini')
  await shown(q, '.settings')
  await q.goForward()
  await shown(q, 'dialog.call')
  await click(q, 'Disconnect')
  await shown(q, 'dialog.settings')
  await click(p, 'Disconnect')
  await click(q, 'Close')
  await hidden(q, 'dialog')
  await click(p, 'Start voice call')
  await q.getByRole('alertdialog').waitFor()
  await click(p, 'Disconnect')
  await hidden(q, '.incomingCall')
  await q.reload()
  await shown(q, '.pageTop')
  await hidden(q, '.incomingCall')
  console.log('Incoming call over settings, decline, reconnect, answer, minimise and hang-up passed', temp)

  // Use the actual browser service worker with a simulated push event. No
  // endpoint is subscribed and no notifications are sent to another device.
  await q.context().grantPermissions(['notifications'], { origin: base })
  const cdp = await q.context().newCDPSession(q)
  let registration
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    for (const r of registrations) if (r.scopeURL === base + '/') registration = r.registrationId
  })
  await cdp.send('ServiceWorker.enable')
  await q.evaluate(async () => {
    PushManager.prototype.subscribe = async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/test_only',
    })
    await navigator.serviceWorker.register('/call-worker.js')
    await navigator.serviceWorker.ready
  })
  assert.ok(registration)
  await click(q, 'Open navigation')
  await click(q, 'Settings')
  await click(q.locator('dialog'), 'Notifications')
  for (const name of [/Call alerts on this device/, /Message alerts on this device/]) {
    const toggle = q.getByRole('switch', { name })
    await toggle.click()
    await q.waitForFunction((el) => el.checked && !el.disabled, await toggle.elementHandle())
  }
  const send = async (text) => {
    await p.locator('.composer textarea').fill(text)
    await p.locator('.composer textarea').press('Enter')
    await p.locator('.message').getByText(text, { exact: true }).waitFor()
  }
  await send('A message while in settings')
  await shown(q, 'dialog.settings .messageBanner')
  await q.screenshot({ path: join(temp, 'phone-message.png'), animations: 'disabled' })
  await click(q, 'Dismiss notification')
  await click(q, 'Close')
  await hidden(q, 'dialog')
  await q.route('https://*.azzagames.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<h1>Game fixture</h1>',
    }),
  )
  if (!(await button(q, 'Close navigation').isVisible())) await click(q, 'Open navigation')
  await click(q, 'Game Hub')
  await click(q, 'Play now')
  await shown(q, '.player')
  await q.goBack()
  await shown(q, '.player.mini')
  await q.goForward()
  await shown(q, '.player:not(.mini)')
  await click(q, 'Fullscreen')
  await send('A message during a game')
  await shown(q, '.player:fullscreen .messageBanner')
  await click(q, 'Dismiss notification')
  await click(p, 'Start voice call')
  await q.getByRole('alertdialog').waitFor()
  const deviceNotifications = (count) =>
    q.evaluate(async (count) => {
      const reg = await navigator.serviceWorker.ready
      const until = Date.now() + 5000
      while (Date.now() < until) {
        const items = await reg.getNotifications()
        if (items.length === count) return items.map(({ title, body, data }) => ({ title, body, data }))
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      throw Error('Timed out waiting for ' + count + ' device notifications')
    }, count)
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: registration, data: '' })
  const [observed] = await deviceNotifications(1)
  assert.equal(observed.title, 'Alexis')
  assert.equal(observed.body, 'Incoming voice call · linkingup')
  await click(q, 'Decline')
  await deviceNotifications(0)
  await shown(q, '.player:not(.mini)')
  await click(q, 'Close game')
  await click(p, 'Disconnect')
  console.log('Game session, fullscreen call overlay and simulated device push passed')
  await q.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await send('Keep this message off the lock screen')
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: registration, data: '' })
  const [notification] = await deviceNotifications(1)
  assert.equal(notification.data.type, 'open-message')
  assert.equal(notification.title, 'Alexis')
  assert.equal(notification.body, 'New message · linkingup')
  assert.doesNotMatch(JSON.stringify(notification), /Keep this message/)
  await hidden(q, '.messageBanner')
  await q.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await q
    .context()
    .serviceWorkers()[0]
    .evaluate(async () => {
      const [notification] = await self.registration.getNotifications()
      self.dispatchEvent(new NotificationEvent('notificationclick', { notification }))
    })
  await q.locator('.message.jumpTarget').getByText('Keep this message off the lock screen').waitFor()
  assert.ok(q.url().endsWith('?message=' + notification.data.message))
  console.log('Settings and game banners, private message push and conversation deep link passed')
  assert.deepEqual(errors, [])
} catch (error) {
  for (const tab of [p, q].filter(Boolean)) {
    console.log(tab.url(), (await tab.locator('body').innerText()).slice(-350), temp)
    await tab.screenshot({ path: join(temp, tab === p ? 'history-failure.png' : 'ring-failure.png') })
  }
  throw error
} finally {
  await browser.close()
  server.kill()
}
