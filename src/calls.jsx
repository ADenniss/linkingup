import { useState, useRef, useEffect } from 'react'
import {
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  Phone,
  PhoneOff,
  Minimize,
  Maximize,
  Play,
  Pause,
} from 'lucide-react'
import { Avatar, Icon, useApp, roomName } from './ui.jsx'
import { tracks } from '../shared.js'

function tone(ctx, freq, at, length, amplitude = 0.09) {
  const oscillator = ctx.createOscillator(),
    gain = ctx.createGain()
  oscillator.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(amplitude, at + 0.014)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start(at)
  oscillator.stop(at + length + 0.05)
}
export function chime(prefs) {
  try {
    const ctx = new AudioContext()
    const f = prefs.tone === 'Pop' ? 330 : prefs.tone === 'Ping' ? 880 : 550
    tone(ctx, f, ctx.currentTime, 0.28)
    tone(ctx, 1.5 * f, ctx.currentTime + 0.11, 0.41)
    setTimeout(() => ctx.close(), 1000)
  } catch {}
}
export function Song({ name }) {
  const [playing, set] = useState(false),
    ctx = useRef(),
    timer = useRef()
  const stop = () => {
    clearInterval(timer.current)
    ctx.current?.close()
    ctx.current = null
    set(false)
  }
  function play() {
    if (playing) return stop()
    document.dispatchEvent(new Event('stopmusic'))
    const c = (ctx.current = new AudioContext()),
      n = tracks.indexOf(name)
    const progression = [
      [0, 4, 7, 11, 7, 4, 12, 11],
      [0, 7, 10, 14, 12, 7, 5, 7],
      [0, 3, 7, 10, 5, 7, 10, 3],
    ][n] || [0]
    let i = 0
    timer.current = setInterval(() => {
      const f = [196, 146.83, 220][n] * 2 ** (progression[i % 8] / 12)
      tone(c, f, c.currentTime, 0.8, 0.07)
      if (i % 4 === 0) tone(c, f / 2, c.currentTime, 1.5)
      i++
    }, [270, 220, 380][n])
    set(true)
  }
  useEffect(() => {
    document.addEventListener('stopmusic', stop)
    return () => {
      document.removeEventListener('stopmusic', stop)
      stop()
    }
  }, [])
  return (
    <button className="secondary" onClick={play}>
      {playing ? <Pause size={16} /> : <Play size={16} />} {name}
    </button>
  )
}
export function useCall({ data, signal, toast, connected }) {
  const [room, setRoom] = useState(''),
    [min, setMin] = useState(false),
    [ring, setRing] = useState(null),
    [muted, setMute] = useState(false),
    [deaf, setDeaf] = useState(false),
    [screen, setScreen] = useState(false),
    [camera, setCamera] = useState(false),
    [local, localStream] = useState(null),
    [streams, update] = useState({}),
    [since, setSince] = useState(0)
  const store = useRef({ peers: new Map(), tracks: [], room: '', muted: false }),
    s = store.current,
    p = data?.me.prefs || {}
  const toggleMute = () => {
    s.muted = !s.muted
    setMute(s.muted)
    if (s.audio) s.audio.enabled = !s.muted && !s.deaf
  }
  const toggleDeaf = () => {
    s.deaf = !s.deaf
    setDeaf(s.deaf)
    if (s.audio) s.audio.enabled = !s.muted && !s.deaf
  }
  function leave() {
    if (s.room) signal({ type: 'leave' })
    s.room = ''
    setRoom('')
    setRing(null)
    update({})
    setScreen(false)
    setCamera(false)
    localStream(null)
    for (const x of s.peers.values()) x.pc.close()
    s.peers.clear()
    for (const t of [s.audio, s.video, s.display]) t?.stop()
    s.video = s.audio = s.display = null
    s.starting = false
  }
  const cameraInput = () => (p.camera ? { deviceId: { ideal: p.camera } } : true)
  async function join(id, video = false) {
    if (s.room === id) {
      setMin(false)
      return
    }
    if (s.starting) return
    if (!connected || !navigator.mediaDevices) {
      toast('Calls require a secure connection and browser media access.')
      return
    }
    if (s.room) leave()
    s.starting = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: p.noise !== false,
          echoCancellation: true,
          ...(p.mic && { deviceId: { ideal: p.mic } }),
        },
        video: video && cameraInput(),
      })
      s.audio = stream.getAudioTracks()[0]
      s.audio.enabled = !s.muted && !s.deaf
      s.video = stream.getVideoTracks()[0]
      setCamera(!!s.video)
      localStream(stream)
      s.room = id
      setRoom(id)
      setSince(Date.now())
      setMin(false)
      setRing(null)
      signal({ type: 'join', room: id, video })
    } catch (e) {
      toast('Call unavailable. Check your microphone and camera permissions.')
    } finally {
      s.starting = false
    }
  }
  function replace() {
    const t = s.display || s.video || null
    for (const x of s.peers.values())
      x.video?.sender?.replaceTrack(t).catch(() => toast('The video track could not be changed.'))
    localStream(new MediaStream([s.audio, t].filter(Boolean)))
    setScreen(!!s.display)
    setCamera(!!s.video)
    signal({ type: 'stream', room: s.room, live: !!s.display })
  }
  async function toggleVideo() {
    try {
      if (s.video) {
        s.video.stop()
        s.video = null
      } else
        s.video = (await navigator.mediaDevices.getUserMedia({ video: cameraInput() })).getVideoTracks()[0]
      replace()
    } catch {
      toast('Camera unavailable.')
    }
  }
  async function share() {
    try {
      if (s.display) {
        s.display.stop()
        s.display = null
      } else {
        s.display = (await navigator.mediaDevices.getDisplayMedia({ video: true })).getVideoTracks()[0]
        s.display.onended = () => {
          s.display = null
          replace()
        }
      }
      replace()
    } catch (e) {
      if (e.name !== 'NotAllowedError') toast('Screen sharing is unavailable.')
    }
  }
  function connection(id, offerer = false) {
    if (s.peers.has(id)) return s.peers.get(id)
    const pc = new RTCPeerConnection({ iceServers: data.ice })
    const audio = offerer && pc.addTransceiver(s.audio, { direction: 'sendrecv' })
    const video = offerer && pc.addTransceiver(s.display || s.video || 'video', { direction: 'sendrecv' })
    const remote = new MediaStream()
    const peer = {
      pc,
      audio,
      video,
      remote,
      buffer: [],
      send: (d) => signal({ type: 'signal', room: s.room, to: id, data: d }),
    }
    s.peers.set(id, peer)
    pc.onicecandidate = (e) => {
      if (e.candidate) peer.send({ ice: e.candidate })
    }
    pc.ontrack = (e) => {
      remote.addTrack(e.track)
      const redraw = () =>
        update((v) => ({
          ...v,
          [id]: { stream: remote, video: remote.getVideoTracks().some((t) => !t.muted) },
        }))
      e.track.onmute = e.track.onunmute = redraw
      redraw()
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed')
        toast('Peer connection failed. This network may need a TURN relay.')
    }
    return peer
  }
  async function event(e) {
    if (e.type === 'ring' && !s.room) {
      setRing(e)
      setTimeout(() => setRing((v) => (v === e ? null : v)), 30000)
      return
    }
    if (e.type === 'removed') return leave()
    if (e.type === 'error' && e.call) leave()
    if (e.room !== s.room || !s.room) return
    if (e.type === 'left') {
      s.peers.get(e.id)?.pc.close()
      s.peers.delete(e.id)
      update((v) => {
        const n = { ...v }
        delete n[e.id]
        return n
      })
      return
    }
    try {
      if (e.type === 'peers')
        for (const id of e.ids) {
          const peer = connection(id, true)
          await peer.pc.setLocalDescription(await peer.pc.createOffer())
          peer.send({ desc: peer.pc.localDescription })
        }
      if (e.type === 'signal') {
        const peer = connection(e.id),
          { pc } = peer
        if (e.data.ice) {
          if (!pc.remoteDescription) peer.buffer.push(e.data.ice)
          else await pc.addIceCandidate(e.data.ice)
        }
        if (e.data.desc) {
          await pc.setRemoteDescription(e.data.desc)
          for (const ice of peer.buffer.splice(0)) await pc.addIceCandidate(ice)
          if (e.data.desc.type === 'offer') {
            // On the answering side use the negotiated transceivers for both directions.
            for (const transceiver of pc.getTransceivers()) {
              const kind = transceiver.receiver.track.kind
              peer[kind] = transceiver
              transceiver.direction = 'sendrecv'
              await transceiver.sender.replaceTrack(kind === 'audio' ? s.audio : s.display || s.video || null)
            }
            await pc.setLocalDescription(await pc.createAnswer())
            peer.send({ desc: pc.localDescription })
          }
        }
      }
    } catch {
      toast('Could not negotiate the call. Try reconnecting.')
    }
  }
  useEffect(() => {
    if (!connected) leave()
  }, [connected])
  useEffect(() => {
    if (ring && !data?.rooms.find((x) => x.id === ring.room)?.call.length) setRing(null)
  }, [data?.rooms])
  return {
    room,
    min,
    setMin,
    ring,
    setRing,
    muted,
    deaf,
    screen,
    camera,
    local,
    streams,
    join,
    leave,
    share,
    toggleVideo,
    toggleMute,
    toggleDeaf,
    event,
    since,
  }
}
function Tile({ id, stream, video, self }) {
  const a = useApp(),
    u = id === a.me.id ? a.me : a.peers[id],
    ref = useRef()
  useEffect(() => {
    ref.current.srcObject = stream
    if (a.me.prefs.speaker) ref.current.setSinkId?.(a.me.prefs.speaker).catch(() => {})
  }, [stream])
  return (
    <div className="callTile">
      <video ref={ref} muted={self || a.call.deaf} playsInline autoPlay style={{ opacity: video ? 1 : 0 }} />
      {!video && <Avatar user={u} size={70} status={false} />}
      <b>{u?.name}</b>
      {!self && (
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          aria-label={'Volume ' + u?.name}
          defaultValue={1}
          onChange={(e) => (ref.current.volume = Number(e.target.value))}
        />
      )}
    </div>
  )
}
export function CallSurface() {
  const a = useApp(),
    c = a.call,
    r = a.rooms.find((r) => r.id === c.room),
    time = Math.max(0, Math.floor((a.now - c.since) / 1000))
  if (c.ring)
    return (
      <div className="ring card row">
        <Avatar user={a.peers[c.ring.id]} />
        <b>{a.peers[c.ring.id]?.name} is calling</b>
        <Icon icon={Phone} label="Answer" onClick={() => c.join(c.ring.room, c.ring.video)} />
        <Icon icon={PhoneOff} label="Decline" onClick={() => c.setRing(null)} />
      </div>
    )
  if (!c.room) return null
  return (
    <div className={'call ' + (c.min ? 'mini' : '')}>
      <div className="row">
        <button className="grow ellipsis" onClick={() => c.setMin(false)}>
          {roomName(r, a)} · {Math.floor(time / 60)}:{String(time % 60).padStart(2, '0')}
        </button>
        <Icon icon={c.min ? Maximize : Minimize} label="Toggle call size" onClick={() => c.setMin(!c.min)} />
      </div>
      <div className="tiles">
        <Tile self id={a.me.id} stream={c.local} video={c.screen || c.camera} />
        {Object.entries(c.streams).map(([id, v]) => (
          <Tile key={id} id={id} {...v} />
        ))}
      </div>
      {!Object.keys(c.streams).length && !c.min && (
        <small>
          {a.me.guest
            ? 'Preview members are fictional. Sign up to call other people.'
            : 'Waiting for someone to join…'}
        </small>
      )}
      <div className="row controls">
        <Icon icon={c.muted ? MicOff : Mic} label="Toggle microphone" onClick={c.toggleMute} />
        <Icon icon={c.deaf ? HeadphoneOff : Headphones} label="Toggle deafen" onClick={c.toggleDeaf} />
        <Icon icon={c.camera ? Video : VideoOff} label="Toggle camera" onClick={c.toggleVideo} />
        <Icon icon={c.screen ? ScreenShareOff : ScreenShare} label="Share screen" onClick={c.share} />
        <Icon icon={PhoneOff} className="hangup" label="Disconnect" onClick={c.leave} />
      </div>
    </div>
  )
}
