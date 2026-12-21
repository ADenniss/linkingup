import { WebSocketServer } from 'ws'
import { connect, disconnect, handleEvent } from './events.js'
export function realtime(server, authorise, origin, session) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64000 })
  server.on('upgrade', (req, socket, head) => {
    const u = authorise(req)
    if (!u || req.url !== '/live' || !origin(req) || !req.headers.origin) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.user = u.id
      ws.session = session(req)
      ws.authenticated = () => !!authorise(req)
      ws.alive = true
      ws.on('pong', () => (ws.alive = true))
      ws.on('error', () => ws.terminate())

      connect(ws)
      ws.on('close', () => disconnect(ws))
      ws.on('message', (raw) => handleEvent(ws, raw, authorise(req)))
    })
  })
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.authenticated()) ws.close(4001)
      else if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 30000).unref()
}
