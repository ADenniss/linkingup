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
const context = await browser.newContext()
const p = await context.newPage()
const endpoint = 'https://fcm.googleapis.com/fcm/send/azza-test'
const room = data.rooms.find((r) => r.name === 'Pixel Lounge')
const message = visibleMessages(guest, room).at(-1)
const alert = { id: 'test', user: guest.id, room: room.id, message: message.id, sender: 'Morgan' }
p.setDefaultTimeout(5000)
const errors = []
p.on('pageerror', (error) => errors.push(error.message))
try {
  const requests = []
  const deliveries = []
  let registration
  const cdp = await context.newCDPSession(p)
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    for (const reg of registrations)
      if (reg.scopeURL === origin + 'linkingup-alerts/') registration = reg.registrationId
  })
  await cdp.send('ServiceWorker.enable')
  await context.addCookies([
    {
      name: '__Host-linkingup',
      url: 'https://linkingup.azzagames.com/',
      value: 'offline',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const headers = {
    'Access-Control-Allow-Origin': 'https://azzagames.com',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type, X-Linkingup',
  }
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'azzagames.com')
      return route.fulfill({ path: join(root, url.pathname === '/' ? 'index.html' : url.pathname) })
    if (url.hostname !== 'linkingup.azzagames.com') return route.abort()
    if (url.pathname === '/api/pending-alerts' || url.pathname === '/api/decline') {
      const req = route.request()
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      deliveries.push({ path: url.pathname, body: req.postDataJSON(), headers: await req.allHeaders() })
      return route.fulfill({
        headers,
        json: {
          silent: true,
          messages: [alert],
          call: { alert: 'incoming', name: 'Riley', until: Date.now() + 30000, video: true },
        },
      })
    }
    if (url.pathname === '/api/state') return route.fulfill({ json: data })
    if (url.pathname === '/api/call-alerts') {
      if (route.request().method() === 'GET') return route.fulfill({ json: { key: 'test-key' } })
      const change = route.request().postDataJSON()
      requests.push(change)
      if (change.kind !== 'messages') data.callPush = !!change.endpoint
      if (change.kind !== 'calls') data.messagePush = !!change.endpoint
      return route.fulfill({ json: { subscribed: data.callPush || data.messagePush } })
    }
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
  await p.addInitScript(() => {
    if (window !== window.top) {
      Notification.requestPermission = () => {
        throw new Error('Unexpected iframe permission request')
      }
      return
    }
    window.permission = 'default'
    window.answer = 'granted'
    window.gestures = []
    Object.defineProperty(Notification, 'permission', { get: () => window.permission })
    Notification.requestPermission = async () => {
      window.gestures.push(navigator.userActivation.isActive)
      return (window.permission = window.answer)
    }
    PushManager.prototype.getSubscription = async () => window.subscription
    PushManager.prototype.subscribe = async (options) => {
      if (options.applicationServerKey !== 'test-key' || !options.userVisibleOnly)
        throw Error('Invalid subscription')
      return (window.subscription = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/azza-test',
        unsubscribe: async () => {
          window.subscription = null
        },
      })
    }
  })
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
  // The parent requests permission from the embedded button's user gesture.
  data.me.guest = false
  await card.click()
  const prompt = inside.locator('.notificationPrompt')
  await prompt.waitFor()
  const setup = prompt.getByRole('button', { name: 'Allow notifications' })
  await setup.waitFor()
  assert.equal(await prompt.locator('a[target=_blank]').count(), 0)
  assert.deepEqual(await p.evaluate(() => gestures), [])
  await prompt.getByRole('button', { name: 'Not now' }).click()
  await panel.getByText('Back to games').click()
  await closed()
  await card.click()
  await chat.waitFor()
  assert.equal(await prompt.count(), 0)
  console.log('Sort, filter, launcher, nested iframe history, explicit close, Escape and direct links passed')
  const frame = () => p.frames().find((f) => f.url().startsWith('https://linkingup.azzagames.com/'))
  const reset = async () => {
    await frame().evaluate((id) => localStorage.removeItem('linkingup.notifications.' + id), data.me.id)
    await p.evaluate(() => {
      window.permission = 'default'
    })
    await frame().evaluate(() => window.dispatchEvent(new Event('focus')))
    await prompt.waitFor()
  }
  await reset()
  await p.evaluate(() => {
    window.answer = 'denied'
    for (const [origin, source] of [
      ['https://linkingup.azzagames.com', window],
      ['https://example.test', document.querySelector('#linkingup-panel iframe').contentWindow],
    ]) {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source,
          ports: [new MessageChannel().port2],
          data: { type: 'linkingup-alerts', action: 'permission' },
        }),
      )
    }
  })
  assert.deepEqual(await p.evaluate(() => gestures), [])
  await setup.click()
  await prompt.waitFor({ state: 'hidden' })
  assert.deepEqual(await p.evaluate(() => gestures), [true])
  assert.deepEqual(requests, [])
  await panel.getByText('Back to games').click()
  await closed()
  await card.click()
  await chat.waitFor()
  await p.evaluate(() => {
    window.answer = 'granted'
  })
  await reset()
  // Simulate a browser that needs a second gesture on the parent page.
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } }),
  )
  await setup.click()
  const confirmation = panel.locator('.linkingup-permission')
  await confirmation.waitFor()
  assert.deepEqual(await p.evaluate(() => gestures), [true])
  await p.evaluate(() => delete navigator.userActivation)
  const before = await frame().evaluate(() => performance.timeOrigin)
  await confirmation.getByRole('button', { name: 'Allow notifications' }).click()
  await prompt.waitFor({ state: 'hidden' })
  assert.equal(await frame().evaluate(() => performance.timeOrigin), before)
  assert.equal(context.pages().length, 1)
  assert.deepEqual(await p.evaluate(() => gestures), [true, true])
  assert.deepEqual(requests, [{ user: data.me.id, endpoint, kind: 'both' }])
  await inside.getByRole('button', { name: 'Settings', exact: true }).click()
  await inside.locator('dialog.settings').getByRole('button', { name: 'Notifications', exact: true }).click()
  const toggle = async (type, expected) => {
    const input = inside.getByRole('switch', { name: new RegExp(type + ' alerts on this device') })
    assert.equal(await input.isChecked(), !expected)
    await input.click()
    await frame().waitForFunction(
      ([el, value]) => el.checked === value && !el.disabled,
      [await input.elementHandle(), expected],
    )
  }
  await toggle('Call', false)
  assert.equal(await p.evaluate(() => subscription?.endpoint), endpoint)
  await toggle('Message', false)
  assert.equal(await p.evaluate(() => subscription), null)
  await toggle('Message', true)
  assert.deepEqual(requests.at(-1), { user: data.me.id, endpoint, kind: 'messages' })
  assert.deepEqual(await p.evaluate(() => gestures), [true, true])
  assert.equal(context.pages().length, 1)
  console.log(
    'Embedded opt-in, Not now, denial, origin and source checks, and independent alert switches passed',
  )
  await toggle('Call', true)
  await panel.getByText('Back to games').click()
  await closed()
  assert.ok(registration)
  await context.grantPermissions(['notifications'], { origin })
  const worker = context.serviceWorkers().find((w) => w.url() === origin + 'linkingup-worker.js')
  await worker.evaluate((endpoint) => {
    PushManager.prototype.getSubscription = async () => ({ endpoint })
  }, endpoint)
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(origin).origin,
    registrationId: registration,
    data: '',
  })
  const notifications = await p.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/linkingup-alerts/')
    const until = Date.now() + 4000
    while (Date.now() < until) {
      const items = await reg.getNotifications()
      if (items.length === 2) return items.map(({ title, body, data }) => ({ title, body, data }))
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw Error('No notification from the Azza Games worker')
  })
  assert.equal(deliveries[0].path, '/api/pending-alerts')
  assert.deepEqual(deliveries[0].body, { endpoint })
  assert.equal(deliveries[0].headers['x-linkingup'], '1')
  assert.match(deliveries[0].headers.cookie, /__Host-linkingup=offline/)
  assert.equal(notifications.find((n) => n.title === 'Morgan').body, 'New message · linkingup')
  assert.equal(notifications.find((n) => n.title === 'Riley').body, 'Incoming video call · linkingup')
  assert.ok(!JSON.stringify(notifications).includes(message.text))
  await worker.evaluate(async () => {
    for (const notification of await self.registration.getNotifications()) {
      const action = notification.data.alert ? 'decline' : ''
      self.dispatchEvent(new NotificationEvent('notificationclick', { notification, action }))
    }
  })
  await inside.locator('.message.jumpTarget').getByText(message.text, { exact: true }).waitFor()
  assert.equal(deliveries[1].path, '/api/decline')
  assert.deepEqual(deliveries[1].body, { alert: 'incoming', endpoint })
  assert.equal(context.pages().length, 1)
  assert.equal(p.url(), origin + '?sort=title&messages=1#by:Aaron')
  assert.ok(
    frame()
      .url()
      .endsWith('?message=' + message.id),
  )
  console.log('Background push, private alert text, decline, and reopening chat in the same tab passed')
  await panel.getByText('Back to games').click()
  await closed()
  // A new login has no subscription on the server yet. Reattach the browser's
  // existing subscription for this account without asking a second time.
  data.callPush = data.messagePush = false
  const restored = p.waitForResponse(
    (r) => r.url().endsWith('/api/call-alerts') && r.request().method() === 'POST',
  )
  await card.click()
  await restored
  await chat.waitFor()
  assert.deepEqual(requests.at(-1), { user: data.me.id, endpoint, kind: 'both' })
  assert.deepEqual(await p.evaluate(() => gestures), [true, true])
  assert.equal(await prompt.count(), 0)
  await p.goto(
    origin +
      '?messages=1#linkingup=' +
      encodeURIComponent(
        JSON.stringify({
          type: 'open-message',
          user: alert.user,
          id: alert.id,
          room: alert.room,
          message: alert.message,
        }),
      ),
  )
  await inside.locator('.message.jumpTarget').getByText(message.text, { exact: true }).waitFor()
  assert.equal(p.url(), origin + '?messages=1')
  console.log('Subscription restoration and notifications opening a fresh Azza Games page passed')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(
    p.frames().map((frame) => frame.url()),
    errors,
    await p.frameLocator('iframe').locator('.notificationPrompt').allTextContents(),
  )
  throw e
} finally {
  await browser.close()
}
