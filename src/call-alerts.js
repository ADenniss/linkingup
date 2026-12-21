import { useEffect, useState } from 'react'
import { api, request } from './ui.jsx'

const tag = 'linkingup-call'
export const supportsPush = () => 'serviceWorker' in navigator && 'PushManager' in window
const choiceKey = (id) => 'linkingup.notifications.' + id
export function rememberAlerts(id, choice) {
  try {
    localStorage.setItem(choiceKey(id), choice)
  } catch {
    // This tab can still use notifications with browser storage disabled.
  }
}
const deviceChoice = ({ callPush, messagePush }) =>
  callPush ? (messagePush ? 'both' : 'calls') : messagePush ? 'messages' : 'off'

// Login creates a new server session. Reuse only this account's existing
// subscription. Permission requests are reserved for a click on Allow.
async function restoreAlerts(user, kind, refresh) {
  const reg = await navigator.serviceWorker.getRegistration()
  const subscription = await reg?.pushManager?.getSubscription()
  if (!subscription) return
  await request('/api/call-alerts', { user, endpoint: subscription.endpoint, kind })
  await refresh()
}

export function useNotificationPrompt(data, refresh) {
  const [prompt, setPrompt] = useState(null)
  useEffect(() => {
    if (!data || data.me.guest) return
    const id = data.me.id
    if (data.callPush || data.messagePush) {
      rememberAlerts(id, deviceChoice(data))
      return
    }
    const embedded = window.top !== window.self
    if (!window.Notification || (!embedded && Notification.permission === 'denied')) return
    let choice
    try {
      choice = localStorage.getItem(choiceKey(id))
    } catch {}
    if (choice) {
      if (
        !embedded &&
        supportsPush() &&
        Notification.permission === 'granted' &&
        ['messages', 'calls', 'both'].includes(choice)
      ) {
        restoreAlerts(id, choice, refresh).catch(() => {})
      }
      return
    }
    if (data.me.prefs.desktop && Notification.permission === 'granted') return
    const close = () => setPrompt(null)
    setPrompt({ type: 'notificationPrompt', close, embedded })
    const sync = (event) => {
      if (event.key === choiceKey(id) && event.newValue) close()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [data?.me.id])
  useEffect(() => {
    if (
      data?.callPush ||
      data?.messagePush ||
      (data?.me.prefs.desktop && window.Notification?.permission === 'granted')
    )
      setPrompt(null)
  }, [data?.callPush, data?.messagePush, data?.me.prefs.desktop])
  return prompt
}

async function enableAlerts(on, kind, user) {
  if (!on) {
    const { subscribed } = await request('/api/call-alerts', { user, endpoint: null, kind })
    if (subscribed) return
    const reg = await navigator.serviceWorker?.getRegistration()
    const subscription = await reg?.pushManager?.getSubscription()
    await subscription?.unsubscribe()
    return
  }
  if (!window.Notification || (!supportsPush() && kind !== 'both'))
    throw new Error(
      'Device alerts require a browser with Web Push. On iPhone, add linkingup to your Home Screen first.',
    )
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted')
    throw new Error('Allow notifications in your browser settings to receive alerts outside linkingup.')
  if (!supportsPush()) {
    await api('prefs', { desktop: true })
    return
  }
  await navigator.serviceWorker.register('/call-worker.js')
  const reg = await navigator.serviceWorker.ready
  const { key } = await request('/api/call-alerts')
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await request('/api/call-alerts', { user, endpoint: subscription.endpoint, kind })
}

export async function updateDeviceAlerts(app, on, kind) {
  await enableAlerts(on, kind, app.me.id)
  const latest = await app.refresh()
  if (latest.me.id === app.me.id) rememberAlerts(app.me.id, deviceChoice(latest))
}

export function useCallAlerts(ring, data, chime) {
  const prefs = data?.me.prefs
  const enabled = data?.callPush || prefs?.desktop
  useEffect(() => {
    if (!ring) return
    const title = document.title
    document.title = 'Incoming ' + (ring.video ? 'video' : 'voice') + ' call · linkingup'
    let alert,
      stopped = false,
      shown = false
    const notify = async () => {
      if (
        !enabled ||
        shown ||
        window.Notification?.permission !== 'granted' ||
        (!document.hidden && document.hasFocus())
      )
        return
      shown = true
      try {
        const reg = await navigator.serviceWorker?.getRegistration()
        if (stopped) return
        if (reg?.active) reg.active.postMessage({ type: 'incoming' })
        else {
          alert = new Notification(ring.name, {
            body: 'Incoming ' + (ring.video ? 'video' : 'voice') + ' call · linkingup',
            silent: prefs.sound === false,
            icon: '/logo.svg',
            tag,
          })
          alert.onclick = () => {
            window.focus()
            alert.close()
          }
        }
      } catch {
        /* The in-app call is still available if permission changed. */
      }
    }
    const sound = () => {
      if (prefs.sound !== false && Date.now() < ring.until && !document.hidden) chime(prefs)
    }
    sound()
    const interval = setInterval(sound, 3600)
    notify()
    document.addEventListener('visibilitychange', notify)
    window.addEventListener('blur', notify)
    return () => {
      stopped = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', notify)
      window.removeEventListener('blur', notify)
      document.title = title
      alert?.close()
      navigator.serviceWorker
        ?.getRegistration()
        .then(async (reg) => {
          if (!reg) return
          for (const n of await reg.getNotifications({ tag })) {
            if (n.data?.alert === ring.alert) n.close()
          }
        })
        .catch(() => {})
    }
  }, [ring?.alert, enabled, prefs?.sound])
}
