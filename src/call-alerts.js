import { useEffect } from 'react'
import { request } from './ui.jsx'

const tag = 'linkingup-call'
export async function enableAlerts(on, kind) {
  if (!on) {
    const { subscribed } = await request('/api/call-alerts', { endpoint: null, kind })
    if (subscribed) return
    const reg = await navigator.serviceWorker?.getRegistration()
    const subscription = await reg?.pushManager?.getSubscription()
    await subscription?.unsubscribe()
    return
  }
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window))
    throw new Error(
      'Device alerts require a browser with Web Push. On iPhone, add linkingup to your Home Screen first.',
    )
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Allow notifications in your browser settings to receive alerts outside linkingup.')
  await navigator.serviceWorker.register('/call-worker.js')
  const reg = await navigator.serviceWorker.ready
  const { key } = await request('/api/call-alerts')
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await request('/api/call-alerts', { endpoint: subscription.endpoint, kind })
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
