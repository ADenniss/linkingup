// No cache or request interception. Only handle opt-in notifications.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

async function showCall({ call, silent }) {
  if (!call || call.until <= Date.now()) return
  const tag = 'linkingup-call'
  const existing = await self.registration.getNotifications({ tag })
  if (existing.some((n) => n.data?.alert === call.alert)) return
  await self.registration.showNotification(call.name, {
    body: call.video ? 'Incoming video call · linkingup' : 'Incoming voice call · linkingup',
    tag,
    icon: '/logo.svg',
    data: { alert: call.alert },
    actions: [
      { action: 'open', title: 'Open call' },
      { action: 'decline', title: 'Decline' },
    ],
    silent,
  })
}

function showMessage({ sender, user, room, message, id }, silent) {
  return self.registration.showNotification(sender, {
    body: 'New message · linkingup',
    tag: 'linkingup-message-' + room,
    icon: '/logo.svg',
    data: { type: 'open-message', user, room, message, id },
    silent,
  })
}

async function onPush() {
  const res = await fetch('/api/pending-alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Linkingup': '1' },
    body: '{}',
  })
  if (!res.ok) return
  const result = await res.json()
  await Promise.all([showCall(result), ...result.messages.map((m) => showMessage(m, result.silent))])
}

self.addEventListener('push', (event) => event.waitUntil(onPush()))
self.addEventListener('message', (event) => {
  if (event.data?.type === 'incoming')
    event.waitUntil(
      fetch('/api/incoming', { cache: 'no-store' }).then(async (res) => {
        if (res.ok) await showCall(await res.json())
      }),
    )
  if (event.data?.type === 'message') event.waitUntil(showMessage(event.data.alert, event.data.silent))
})

async function handleClick(action, data) {
  const message = data?.type === 'open-message'
  if (!message && action === 'decline') {
    await fetch('/api/decline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Linkingup': '1' },
      body: JSON.stringify({ alert: data.alert }),
    })
    return
  }
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const tab = clients.find((c) => c.frameType === 'top-level')
  if (tab) {
    tab.postMessage(message ? data : { type: 'check-call' })
    // Browsers can restrict focus. The destination should still update.
    await tab.focus().catch(() => {})
  } else {
    const path = message
      ? '/#/chat/' + encodeURIComponent(data.room) + '?message=' + encodeURIComponent(data.message)
      : '/'
    await self.clients.openWindow(path)
  }
}
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(handleClick(event.action, event.notification.data))
})
