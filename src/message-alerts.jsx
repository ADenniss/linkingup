import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageCircle, X } from 'lucide-react'
import { Avatar, Icon, useApp } from './ui.jsx'
import { chime } from './calls.jsx'
import { embedded, relayAlert } from './azza-alerts.js'

// The text preview stays inside linkingup, even if the screen is locked.
async function browserAlert({ id, sender, user, room, message }, silent, open) {
  if (embedded) return relayAlert({ type: 'message', alert: { id, sender, user, room, message }, silent })
  try {
    let reg = await navigator.serviceWorker?.getRegistration()
    if (!reg && navigator.serviceWorker && window.top === window.self) {
      await navigator.serviceWorker.register('/call-worker.js')
      reg = await navigator.serviceWorker.ready
    }
    if (reg?.active) {
      reg.active.postMessage({ type: 'message', alert: { id, sender, user, room, message }, silent })
      return
    }
  } catch {
    // Some browsers allow tab notifications without service worker access.
  }
  try {
    const notification = new Notification(sender, {
      body: 'New message · linkingup',
      tag: 'linkingup-message-' + room,
      icon: '/logo.svg',
      silent,
    })
    notification.onclick = () => {
      notification.close()
      window.focus()
      open({ id, user, room, message })
    }
  } catch {
    // Browser permission can be revoked while the tab is open.
  }
}

export function useMessageAlerts(ref, quiet) {
  const [banners, setBanners] = useState([])
  useEffect(() => {
    if (quiet) setBanners([])
  }, [quiet])
  const dismiss = useCallback((id) => setBanners((list) => list.filter((a) => a.id !== id)), [])
  const open = async (alert) => {
    const app = ref.current
    if (alert.user !== app.me.id) return
    dismiss(alert.id)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    // A first DM can arrive before the room list has refreshed.
    if (!app.rooms.some((r) => r.id === alert.room)) {
      const latest = await app.refresh().catch(() => null)
      if (!latest?.rooms.some((r) => r.id === alert.room))
        return app.toast('This conversation is unavailable.')
    }
    app.chat(alert.room, alert.message)
    app.act('alerts', { id: alert.id })
  }
  const receive = (alert) => {
    const { me, messagePush } = ref.current
    if (alert.user !== me.id || alert.from === me.id || me.status === 'dnd') return
    const native = embedded
      ? messagePush
      : (messagePush || me.prefs.desktop) && window.Notification?.permission === 'granted'
    const silent = me.prefs.sound === false
    if (native && (document.hidden || !document.hasFocus())) {
      // Hidden subscribed sessions already receive a server push.
      if (!(messagePush && document.hidden)) browserAlert(alert, silent, open)
      if (document.hidden) return
    } else if (!silent) chime(me.prefs)
    setBanners((list) => [alert, ...list.filter((a) => a.room !== alert.room)].slice(0, 3))
  }
  return { banners, dismiss, open, receive }
}

function Banner({ alert }) {
  const a = useApp()
  const { open, dismiss } = a.messageAlerts
  const [hovered, hover] = useState(false)
  const [focused, focus] = useState(false)
  const sender = a.peers[alert.from]
  const room = a.rooms.find((r) => r.id === alert.room)
  const label = room?.server ? '#' + room.name : room?.kind === 'group' ? room.name : 'Direct message'
  useEffect(() => {
    if (hovered || focused) return
    let timeout
    const schedule = () => {
      clearTimeout(timeout)
      if (!document.hidden) timeout = setTimeout(() => dismiss(alert.id), 6000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [alert.id, hovered, focused, dismiss])
  return (
    <div
      className="messageBanner"
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
      onFocus={() => focus(true)}
      onBlur={() => focus(false)}
    >
      <button className="grow" onClick={() => open(alert)} title={'Open message from ' + alert.sender}>
        <Avatar user={sender} status={false} size={42} />
        <span className="grow">
          <small>
            <MessageCircle size={13} />
            {label}
          </small>
          <b>{alert.sender}</b>
          <span className="ellipsis" dir="auto">
            {alert.text}
          </span>
        </span>
      </button>
      <Icon icon={X} label="Dismiss notification" size={17} onClick={() => dismiss(alert.id)} />
    </div>
  )
}

export function MessageBanners() {
  const a = useApp()
  const [host, setHost] = useState(null)
  useEffect(() => {
    const sync = () =>
      setHost(
        document.querySelector('dialog.call[open], dialog[open]:last-of-type') || document.fullscreenElement,
      )
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [a.modal?.type, a.modal?.id, a.modal?.item?.id, a.call.room, a.call.min, a.call.ring?.alert])
  if (a.call.ring || a.me.status === 'dnd') return null
  const stack = (
    <div className="messageBanners" aria-live="polite" aria-relevant="additions">
      {a.messageAlerts.banners.map((alert) => (
        <Banner key={alert.id} alert={alert} />
      ))}
    </div>
  )
  return host ? createPortal(stack, host) : stack
}
