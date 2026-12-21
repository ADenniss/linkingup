import { useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MessageCircle,
  Gamepad2,
  Bot,
  Compass,
  Plus,
  Settings,
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  Users,
  UserPlus,
  Bell,
  Search,
  ChevronDown,
  Volume2,
  Hash,
  Video,
  Trophy,
  LockKeyhole,
  Megaphone,
  SquarePen,
  Inbox,
  Crown,
} from 'lucide-react'
import {
  Context,
  useApp,
  request,
  api,
  zone,
  Icon,
  Avatar,
  SearchBox,
  ago,
  Art,
  other,
  roomName,
  Section,
  Modal,
  Field,
  Form,
  Empty,
  permit,
  statusText,
} from './ui.jsx'
import { Chat, ChatModal } from './chat.jsx'
import { Accounts, Friends, Owner, NotificationPrompt } from './accounts.jsx'
import { Communities, ServerModal } from './servers.jsx'
import { Games, GameModal, Player } from './games.jsx'
import { Bots, BotModal, Editor } from './bots.jsx'
import { useCall, CallSurface, chime } from './calls.jsx'
import { useNotificationPrompt } from './call-alerts.js'
import { listenForAzzaAlerts } from './azza-alerts.js'
import { MessageBanners, useMessageAlerts } from './message-alerts.jsx'
import { useNavigation } from './navigation.js'
import './style.css'

const channelIcons = {
  voice: Volume2,
  video: Video,
  gaming: Gamepad2,
  private: LockKeyhole,
  bots: Bot,
  announcements: Megaphone,
  leaderboards: Trophy,
}
const total = (list) => list.reduce((sum, r) => sum + r.unread, 0)
function Rail() {
  const a = useApp()
  return (
    <nav className="rail" aria-label="Navigation">
      <button title="linkingup" className="mark" onClick={() => a.home()}>
        <img src="/logo.svg" alt="linkingup" />
      </button>
      {[
        [MessageCircle, 'Messages', () => a.home(), ['chat', 'friends'].includes(a.page) && !a.server],
        [Gamepad2, 'Game Hub', () => a.go('games'), a.page === 'games'],
        [Bot, 'Bot Store', () => a.go('bots'), ['bots', 'editor'].includes(a.page)],
        [Compass, 'Discover servers', () => a.go('discover'), a.page === 'discover'],
      ].map(([I, label, fn, on]) => (
        <button
          key={label}
          className={'tool ' + (on ? 'active' : '')}
          aria-label={label}
          title={label}
          onClick={fn}
        >
          <I size={24} fill={on ? 'currentColor' : 'none'} strokeWidth={2} />
        </button>
      ))}
      <div className="rule" />
      {a.servers.map((s) => (
        <button
          key={s.id}
          className={'tool serverIcon ' + (a.server?.id === s.id ? 'active' : '')}
          title={s.name}
          aria-label={s.name}
          onClick={() => a.gotoServer(s.id)}
        >
          <Art id={s.icon} />
          {!!total(a.rooms.filter((r) => r.server === s.id)) && <i />}
        </button>
      ))}
      <button
        aria-label="Add a server"
        title="Add a server"
        className="tool add"
        onClick={() => a.open('addServer')}
      >
        <Plus />
      </button>
      <div className="spacer" />
      {a.me.owner && (
        <Icon icon={Crown} className="crown" label="Owner panel" onClick={() => a.go('owner')} />
      )}
      <Icon icon={Settings} size={23} label="Settings" onClick={() => a.open('settings')} />
    </nav>
  )
}
function ProfileStrip() {
  const a = useApp(),
    u = a.me,
    c = a.call
  return (
    <div className="profileStrip">
      {c.room && (
        <button className="callStrip" onClick={() => c.setMin(false)}>
          <Volume2 size={16} /> In a call ·{' '}
          {roomName(
            a.rooms.find((r) => r.id === c.room),
            a,
          )}
        </button>
      )}
      <div className="row">
        <button className="row grow" title="My profile" onClick={() => a.open('profile', { id: u.id })}>
          <Avatar user={u} size={39} />
          <div className="grow">
            <b>{u.name}</b>
            <small>{u.guest ? 'Guest preview' : statusText(u.status)}</small>
          </div>
        </button>
        <Icon
          icon={c.muted ? MicOff : Mic}
          className={c.muted ? 'dangerText' : ''}
          label={c.muted ? 'Unmute microphone' : 'Mute microphone'}
          onClick={c.toggleMute}
        />
        <Icon
          icon={c.deaf ? HeadphoneOff : Headphones}
          className={c.deaf ? 'dangerText' : ''}
          label={c.deaf ? 'Undeafen' : 'Deafen'}
          onClick={c.toggleDeaf}
        />
        <Icon icon={Settings} label="User settings" onClick={() => a.open('settings')} />
      </div>
    </div>
  )
}
function Sidebar() {
  const a = useApp(),
    q = a.where.sidebar || '',
    search = (sidebar) => a.select({ sidebar }, 'memory'),
    ref = useRef(),
    s = a.server
  useEffect(() => {
    const f = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        if (innerWidth <= 870) a.setDrawer(true)
        ref.current?.querySelector('input')?.focus()
      }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
  const directs = a.rooms
    .filter((r) => !r.server && roomName(r, a)?.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0))
  const alerts = a.alerts.filter((n) => !n.read).length
  return (
    <aside className="sidebar">
      {s ? (
        <>
          <button className="brand" onClick={() => a.open('serverSettings')}>
            <span className="ellipsis">{s.name}</span>
            <ChevronDown size={18} />
          </button>
          <div className="sidebarScroll">
            <div className="sideNav">
              <button onClick={() => a.open('serverSettings')}>
                <Settings size={19} />
                Server details
              </button>
              {permit(s, a.me) && (
                <button onClick={() => a.open('serverSettings', { tab: 'Invite' })}>
                  <UserPlus size={19} />
                  Invite friends
                </button>
              )}
            </div>
            {[...new Set(a.rooms.filter((r) => r.server === s.id).map((r) => r.category))].map((cat) => (
              <div key={cat} className="channels">
                <Section label={cat}>
                  {permit(s, a.me, 'channels') && (
                    <Icon
                      label={'Add channel to ' + cat}
                      icon={Plus}
                      size={17}
                      onClick={() => a.open('channel', { category: cat })}
                    />
                  )}
                </Section>
                {a.rooms
                  .filter((r) => r.server === s.id && r.category === cat)
                  .map((r) => {
                    const I = channelIcons[r.kind] || Hash
                    return (
                      <button
                        key={r.id}
                        className={'channel ' + (a.room?.id === r.id ? 'selected' : '')}
                        onClick={() => {
                          a.chat(r.id)
                          if (['voice', 'video'].includes(r.kind) && a.call.room !== r.id)
                            a.call.join(r.id, r.kind === 'video')
                        }}
                      >
                        <I size={19} />
                        <span className="ellipsis">{r.name}</span>
                        {!!r.unread && <em>{r.unread}</em>}
                        {!!r.call.length && <small>{r.call.length} live</small>}
                      </button>
                    )
                  })}
              </div>
            ))}
            {permit(s, a.me, 'channels') && (
              <button className="subtle" onClick={() => a.open('channel')}>
                <Plus size={16} />
                New channel
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="brand">
            <button className="wordmark" onClick={() => a.home()}>
              linking<span>up</span>
            </button>
            <Icon icon={SquarePen} label="New message" size={19} onClick={() => a.open('newChat')} />
          </div>
          <div className="sidebarScroll" ref={ref}>
            <SearchBox placeholder="Search messages" value={q} onChange={search}>
              <kbd>⌘ K</kbd>
            </SearchBox>
            <div className="sideNav">
              <button className={a.page === 'friends' ? 'selected' : ''} onClick={() => a.go('friends')}>
                <Users size={19} />
                Friends {!!a.me.incoming.length && <em>{a.me.incoming.length}</em>}
              </button>
              <button onClick={() => a.open('alerts')}>
                <Bell size={19} />
                Notifications {!!alerts && <em>{alerts}</em>}
              </button>
            </div>
            <Section label="Direct messages">
              <Icon icon={Plus} label="Create conversation" size={18} onClick={() => a.open('newChat')} />
            </Section>
            {directs.map((r) => {
              const v = other(r, a),
                l = r.last,
                group = r.kind === 'group',
                active = a.room?.id === r.id && a.page === 'chat'
              return (
                <button
                  key={r.id}
                  className={'direct ' + (active ? 'selected ' : '') + (r.unread ? 'unread' : '')}
                  onClick={() => {
                    a.chat(r.id)
                  }}
                >
                  <Avatar user={group ? null : v} src={r.icon} size={42} />
                  <div className="grow">
                    <div className="row">
                      <b className="ellipsis">{roomName(r, a)}</b>
                      {l && <time>{ago(l.at, a.now)}</time>}
                    </div>
                    <div className="row preview">
                      <span className="ellipsis">
                        {l?.from === a.me.id
                          ? 'You: '
                          : group && a.peers[l?.from]
                            ? a.peers[l.from].name + ': '
                            : ''}
                        {l?.text || l?.file?.name || (l?.art ? 'Shared a photo' : 'Start a conversation')}
                      </span>
                      {!!r.unread && !active && <em>{r.unread}</em>}
                    </div>
                  </div>
                </button>
              )
            })}
            {!directs.length && (
              <p className="quiet">{q ? 'No matching chats.' : 'Start a chat with a friend.'}</p>
            )}
            {q && (
              <button className="subtle" onClick={() => a.open('globalSearch', { q })}>
                <Search size={16} />
                Search in conversations
              </button>
            )}
          </div>
        </>
      )}
      <ProfileStrip />
    </aside>
  )
}
function BaseModals() {
  const a = useApp(),
    m = a.modal
  if (!m) return null
  if (m.type === 'notificationPrompt') return <NotificationPrompt />
  if (m.type === 'ownerSetup')
    return (
      <Modal title="Set up the site owner">
        <Form
          save="Claim owner access"
          onSubmit={async (b) => {
            await request('/api/account', b)
            await a.refresh()
            a.go('owner', {}, true)
          }}
        >
          <p>
            Confirm that <b>@{a.me.handle}</b> should manage linkingup. Only one account can claim site
            ownership.
          </p>
          <Field
            label="Your account password"
            type="password"
            name="current"
            autoComplete="current-password"
            required
          />
          <Field
            label="Private owner key"
            type="password"
            name="ownerKey"
            autoComplete="off"
            required
            maxLength={128}
          />
          <small>Use the private key saved on the site owner's computer. Keep this key to yourself.</small>
        </Form>
      </Modal>
    )
  if (m.type === 'confirm')
    return (
      <Modal title={m.title}>
        <Form
          save={m.save || 'Confirm'}
          onSubmit={async () => {
            await m.run()
            a.close()
          }}
        >
          <p>{m.text}</p>
        </Form>
      </Modal>
    )
  if (m.type === 'alerts')
    return (
      <Modal
        title="Notifications"
        foot={
          <button className="secondary" onClick={() => a.act('alerts')}>
            Mark all read
          </button>
        }
      >
        {!a.alerts.length && !a.me.incoming.length && <Empty icon={Inbox} title="You’re all caught up" />}
        {!!a.me.incoming.length && (
          <button className="notice" onClick={() => a.go('friends', { tab: 'Pending' })}>
            <UserPlus />
            {a.me.incoming.length} friend requests
          </button>
        )}
        {a.alerts.map((n) => (
          <button
            key={n.id}
            className={'notice ' + (n.read ? 'quiet' : '')}
            onClick={() => {
              if (n.message) return a.messageAlerts.open(n)
              a.act('alerts', { id: n.id })
              if (n.room) a.chat(n.room)
              else a.go(n.kind === 'games' ? 'games' : n.kind === 'requests' ? 'friends' : 'bots')
            }}
          >
            {n.message ? <MessageCircle size={17} /> : <Bell size={17} />}
            <span>
              {n.sender && <b>{n.sender} · </b>}
              {n.text}
              <small>{ago(n.at)} ago</small>
            </span>
          </button>
        ))}
      </Modal>
    )
  if (m.type === 'report')
    return (
      <Modal title="Report">
        <Form
          save="Submit report"
          onSubmit={async (v) => {
            await api('report', { ...v, target: m.id })
            a.close()
            a.toast('Report sent to the website owner.')
          }}
        >
          <Field label="What happened?">
            <textarea required name="why" maxLength={500} />
          </Field>
        </Form>
      </Modal>
    )
  if (['settings', 'auth', 'profile', 'newChat'].includes(m.type)) return <Accounts />
  if (['serverSettings', 'addServer', 'channel', 'moderate', 'previewServer'].includes(m.type))
    return <ServerModal />
  if (m.type === 'game') return <GameModal />
  if (m.type === 'bot') return <BotModal />
  return <ChatModal />
}
function App() {
  const [data, set] = useState(null),
    [toastText, notice] = useState(''),
    [failure, fail] = useState(''),
    [connected, setLive] = useState(true)
  const [now, setNow] = useState(Date.now()),
    [player, setPlayer] = useState(null),
    drafts = useRef(new Map()),
    [revision, rev] = useState(0)
  const [typing, setTyping] = useState({}),
    ref = useRef({}),
    socket = useRef(),
    timer = useRef(),
    sequence = useRef(0),
    begun = useRef(false)
  const toast = useCallback((text) => {
    notice(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => notice(''), 3800)
  }, [])
  const refresh = useCallback(async () => {
    const n = ++sequence.current
    const d = await request('/api/state')
    if (n === sequence.current) {
      if (ref.current.me && d.me.id !== ref.current.me.id) {
        history.replaceState(null, '', location.pathname)
        location.reload()
        return d
      }
      set(d)
      rev((v) => v + 1)
    }
    return d
  }, [])
  const act = async (op, b, done) => {
    try {
      const out = await api(op, b)
      await refresh()
      done?.(out)
      return out
    } catch (e) {
      toast(e.message)
      return null
    }
  }
  const navigation = useNavigation(data, refresh, toast)
  const { where, drawer, go, open, setDrawer, layer } = navigation
  const chat = (id, jump) => go('chat', { id, jump })
  const play = (game) => {
    setPlayer(game)
    if (game) layer('game', game.id)
    else navigation.endLayer('game', player.id)
  }
  const gotoServer = (id) => {
    const r = data.rooms.find((r) => r.server === id)
    if (r) chat(r.id)
  }
  const home = () => {
    const r = data.rooms.filter((r) => !r.server).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0))[0]
    if (r) chat(r.id)
    else go('friends')
  }
  const signal = (e) => {
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify(e))
  }
  const call = useCall({ data, signal, toast, connected, navigation })
  const prompt = useNotificationPrompt(data, refresh, connected)
  const modal = navigation.modal || (!call.ring && !call.room && !player && !drawer ? prompt : null)
  const messageAlerts = useMessageAlerts(ref, data?.me.status === 'dnd')
  const room = where.page === 'chat' && data?.rooms.find((r) => r.id === where.id),
    server = data?.servers.find((s) => s.id === room?.server)
  const a = {
    ...data,
    ...navigation,
    modal,
    page: where.page,
    drafts: drafts.current,
    room,
    server,
    toast,
    refresh,
    act,
    chat,
    home,
    gotoServer,
    connected,
    call,
    messageAlerts,
    now,
    typing,
    player,
    play,
    mini: navigation.game !== player?.id,
    setMini: (mini) => layer('game', mini ? undefined : player.id),
    signal,
    revision,
    auth: (tab = 'Sign up') => open('auth', { tab }),
    confirm: (title, text, run, save) => open('confirm', { title, text, run, save }),
  }
  ref.current = a
  useEffect(() => {
    if (begun.current) return
    begun.current = true
    ;(async () => {
      let d
      try {
        d = await refresh()
      } catch (e) {
        if (e.status !== 401) throw e
        await request('/api/auth', { op: 'guest', zone })
        d = await refresh()
      }
      if (d.me.zone !== zone) d = await api('prefs', { zone }).then(refresh)
      await navigation.start(d)
    })().catch((e) => (ref.current.me ? toast(e.message) : fail(e.message)))
  }, [])
  useEffect(() => {
    if (!data?.me) return
    let closed = false,
      update,
      retry
    const schedule = () => {
      clearTimeout(update)
      update = setTimeout(
        () =>
          refresh().catch((e) => {
            if (e.status === 401) location.reload()
          }),
        65,
      )
    }
    const connect = () => {
      const ws = (socket.current = new WebSocket(
        (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/live',
      ))
      ws.onopen = () => {
        setLive(true)
        visibility()
        schedule()
      }
      ws.onmessage = (ev) => {
        const e = JSON.parse(ev.data),
          app = ref.current
        if (['refresh', 'message', 'seen', 'notification'].includes(e.type)) schedule()
        else if (e.type === 'typing')
          setTyping((v) => ({ ...v, [e.room]: { id: e.id, until: Date.now() + 3200 } }))
        else if (e.type === 'pause') document.dispatchEvent(new Event('stopmusic'))
        else if (e.type === 'error') {
          toast(e.message)
          app.call.event(e)
        } else app.call.event(e)
        if (e.type === 'notification' && e.alert.message) app.messageAlerts.receive(e.alert)
        else if (
          e.type === 'notification' &&
          e.alert.kind !== 'calls' &&
          app.me.status !== 'dnd' &&
          (app.room?.id !== e.alert.room || document.hidden)
        ) {
          if (app.me.prefs.sound !== false) chime(app.me.prefs)
          if (app.me.prefs.desktop && window.Notification?.permission === 'granted')
            new Notification('linkingup', { body: e.alert.text })
          else if (!document.hidden) toast(e.alert.text)
        }
      }
      ws.onclose = (e) => {
        if (!closed) {
          setLive(false)
          if (e.code === 4001) location.reload()
          else retry = setTimeout(connect, 2000)
        }
      }
    }
    connect()
    const tick = setInterval(() => {
      const now = Date.now()
      if (ref.current.me.reset <= now && ref.current.now < ref.current.me.reset) schedule()
      setNow(now)
    }, 1000)
    const onFocus = () => {
      schedule()
      if (zone !== ref.current.me.zone) api('prefs', { zone }).catch(() => {})
    }
    const visibility = () => signal({ type: 'visibility', hidden: document.hidden })
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', onFocus)
    return () => {
      closed = true
      clearInterval(tick)
      clearTimeout(retry)
      clearTimeout(update)
      socket.current?.close()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('focus', onFocus)
    }
  }, [data?.me.id])
  useEffect(() => {
    // A notification can open a fresh panel. Its first history entry must
    // exist before the parent sends the target conversation.
    if (!navigation.ready) return
    const onNotification = (event) => {
      if (event.data?.type === 'check-call') refresh().catch(() => {})
      if (event.data?.type === 'open-message') ref.current.messageAlerts.open(event.data)
    }
    navigator.serviceWorker?.addEventListener('message', onNotification)
    const stopAzzaAlerts = listenForAzzaAlerts(onNotification)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onNotification)
      stopAzzaAlerts?.()
    }
  }, [navigation.ready, refresh])
  useEffect(() => {
    if (toastText && modal && !call.ring && document.querySelector('dialog')) {
      const div = document.createElement('div')
      div.className = 'toast'
      div.textContent = toastText
      document.querySelector('dialog')?.appendChild(div)
      return () => div.remove()
    }
  }, [toastText, modal, call.ring?.alert])
  if (!data || !navigation.ready)
    return (
      <div className="splash">
        <img src="/logo.svg" alt="" />
        {failure ? (
          <>
            <p>{failure}</p>
            <button className="primary" onClick={() => location.reload()}>
              Retry
            </button>
          </>
        ) : (
          <h2>linkingup</h2>
        )}
      </div>
    )
  const prefs = data.me.prefs,
    Page =
      { friends: Friends, games: Games, bots: Bots, editor: Editor, discover: Communities, owner: Owner }[
        a.page
      ] || (room ? Chat : Friends)
  return (
    <Context.Provider value={a}>
      <main
        className={
          'app ' +
          (drawer ? 'drawer ' : '') +
          (prefs.theme === 'Light' ? 'light ' : '') +
          (prefs.reduced ? 'reduce ' : '') +
          (a.page === 'chat' || a.page === 'friends' ? 'home' : 'full')
        }
        style={{ '--accent': prefs.accent || '#8565ff', '--font': (prefs.font || 15) + 'px' }}
        lang={prefs.language || 'en'}
      >
        {drawer && (
          <button aria-label="Close navigation" className="shade" onClick={() => setDrawer(false)} />
        )}
        <Rail />
        <Sidebar />
        <section className="workspace">
          {!connected && <div className="offline">Reconnecting to linkingup…</div>}
          <Page key={a.page + ':' + (where.id || where.copy || '')} />
        </section>
        {player && <Player key={player.id} />}
        {modal && <BaseModals key={modal.type + (modal.id || modal.item?.id || '')} />}
        <CallSurface />
        <MessageBanners />
        {toastText && !modal && !call.ring && (
          <div role="status" className="toast">
            {toastText}
          </div>
        )}
      </main>
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
