// The top-level site owns its permission and push subscription. Keep account
// changes and API calls in the signed-in frame.
const host = 'https://azzagames.com'
export const embedded = window.top !== window.self

function send(action, options, ports = []) {
  window.parent.postMessage({ type: 'linkingup-alerts', action, ...options }, host, ports)
}

export function azzaAlerts(action, options) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    const timer = setTimeout(
      () => {
        port1.close()
        reject(new Error('Azza Games didn’t respond. Reload Azza Games and try again.'))
      },
      action === 'permission' ? 120000 : action === 'status' ? 3000 : 20000,
    )
    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      port1.close()
      if (data.error) reject(new Error(data.error))
      else resolve(data)
    }
    send(action, options, [port2])
  })
}

export function relayAlert(alert) {
  send('notify', { alert })
}

export function listenForAzzaAlerts(onNotification) {
  if (!embedded) return
  const receive = (event) => {
    if (event.source !== window.parent || event.origin !== host) return
    const data = event.data
    if (
      data?.type === 'open-message' &&
      ![data.id, data.user, data.room, data.message].every(
        (v) => typeof v === 'string' && /^[\w-]{1,128}$/.test(v),
      )
    )
      return
    onNotification(event)
  }
  window.addEventListener('message', receive)
  send('ready')
  return () => window.removeEventListener('message', receive)
}
