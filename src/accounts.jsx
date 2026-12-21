import { useEffect, useState } from 'react'
import {
  Users,
  UserPlus,
  X,
  MessageCircle,
  Phone,
  Menu,
  Crown,
  ChevronRight,
  Gamepad2,
  BellRing,
} from 'lucide-react'
import {
  useApp,
  api,
  request,
  zone,
  Icon,
  Avatar,
  SearchBox,
  Modal,
  Field,
  Form,
  Empty,
  Art,
  CheckRow,
  PersonRow,
  statusText,
  ArtPick,
  Tabs,
  useRemote,
  permit,
  options,
  words,
} from './ui.jsx'
import { rememberAlerts, supportsPush, updateDeviceAlerts } from './call-alerts.js'
import { chime } from './calls.jsx'

export function PageTop({ title, children }) {
  const a = useApp()
  return (
    <header className="pageTop">
      <Icon icon={Menu} label="Open navigation" className="mobileMenu" onClick={() => a.setDrawer(true)} />
      <h2>{title}</h2>
      <div className="spacer" />
      {children}
      {a.me.guest && (
        <button className="primary small" onClick={() => a.auth()}>
          Sign up
        </button>
      )}
    </header>
  )
}
export function Friends() {
  const a = useApp(),
    u = a.me,
    tab = a.where.tab || 'All',
    change = (tab) => a.select({ tab, q: '' }),
    q = a.where.q || '',
    set = (q) => a.select({ q }, 'memory')
  const [found] = useRemote('find', { q: tab === 'Add friend' ? q : '' }, a.revision)
  const people = (tab === 'Pending' ? [...u.incoming, ...a.outgoing] : u.friends)
    .map((x) => a.peers[x])
    .filter((v) => v && words(v.name + ' ' + v.handle, q) && (tab !== 'Online' || v.status !== 'offline'))
  return (
    <>
      <PageTop title="Friends">
        <Icon icon={UserPlus} label="Add friend" onClick={() => change('Add friend')} />
      </PageTop>
      <div className="scroll">
        <div className="inner stack">
          <Tabs tabs={['All', 'Online', 'Pending', 'Add friend']} active={tab} change={change} />
          <SearchBox
            value={q}
            onChange={set}
            placeholder={tab === 'Add friend' ? 'Find someone by username' : 'Search friends'}
          />
          {a.me.guest && (
            <div className="hint">
              You’re trying a private preview.{' '}
              <button className="textLink" onClick={() => a.auth()}>
                Create an account
              </button>{' '}
              to connect with real people.
            </div>
          )}
          {tab === 'Add friend' && !(found || []).length && (
            <Empty icon={UserPlus} title={q ? 'No users found' : 'Find friends on linkingup'}>
              <p>Enter a name or username above, or join a public community.</p>
              <button className="secondary" onClick={() => a.go('discover')}>
                Discover servers
              </button>
            </Empty>
          )}
          {tab !== 'Add friend' && !people.length && (
            <Empty icon={Users} title="No friends here yet">
              <button className="primary" onClick={() => change('Add friend')}>
                Find friends
              </button>
            </Empty>
          )}
          {(tab === 'Add friend' ? found || [] : people).map((v) => (
            <PersonRow key={v.id} u={v} desc={v.sample ? statusText(v.status) : '@' + v.handle}>
              {u.friends.includes(v.id) ? (
                <>
                  <Icon
                    icon={MessageCircle}
                    label="Message"
                    onClick={() => a.act('conversation', { users: [v.id] }, (d) => a.chat(d.room))}
                  />
                  <Icon
                    icon={Phone}
                    label="Call"
                    onClick={() =>
                      a.act('conversation', { users: [v.id] }, (d) => {
                        a.chat(d.room)
                        a.call.join(d.room)
                      })
                    }
                  />
                </>
              ) : u.incoming.includes(v.id) ? (
                <>
                  <button
                    className="primary small"
                    onClick={() => a.act('friend', { op: 'accept', id: v.id })}
                  >
                    Accept
                  </button>
                  <Icon
                    icon={X}
                    label="Decline"
                    onClick={() => a.act('friend', { op: 'decline', id: v.id })}
                  />
                </>
              ) : a.outgoing.includes(v.id) ? (
                <button className="secondary" onClick={() => a.act('friend', { op: 'decline', id: v.id })}>
                  Cancel request
                </button>
              ) : (
                <button
                  className="primary small"
                  onClick={() => a.act('friend', { op: 'request', id: v.id })}
                >
                  Add friend
                </button>
              )}
            </PersonRow>
          ))}
        </div>
      </div>
    </>
  )
}
function Auth() {
  const a = useApp(),
    tab = a.modal.tab,
    set = (tab) => a.changeModal({ tab, done: false }),
    [avatar, choose] = useState('a0'),
    done = a.modal.done
  const signup = tab === 'Sign up',
    login = tab === 'Log in',
    forgot = tab === 'Forgot password'
  return (
    <Modal title={tab} className="auth">
      <div className="authLogo">
        <img src="/logo.svg" alt="" />
        linkingup
      </div>
      {a.modal.ownerSetup && (
        <p>Sign up or log in with your own account. You'll need the private owner key in the next step.</p>
      )}
      {done ? (
        <p>If the address is registered, a recovery link is on its way.</p>
      ) : (
        <Form
          save={forgot ? 'Send recovery link' : signup ? 'Create account' : tab}
          onSubmit={async (b) => {
            await request('/api/auth', {
              ...b,
              op: signup ? 'signup' : login ? 'login' : forgot ? 'forgot' : 'reset',
              zone,
              token: tab === 'Reset password' ? a.modal.token : b.token,
              avatar: avatar.slice(1),
            })
            if (forgot) return a.changeModal({ done: true }, 'memory')
            a.reload()
          }}
        >
          {signup && (
            <>
              <p>Start with your own account. Preview chats stay separate.</p>
              <ArtPick value={avatar} change={choose} allowUpload={false} />
              <Field label="Display name" name="name" required maxLength={36} />
            </>
          )}
          {tab === 'Use recovery code' && (
            <Field label="Single-use recovery code" name="token" autoComplete="off" required />
          )}
          {(signup || forgot) && (
            <Field label="Email" name="email" type="email" autoComplete="email" required />
          )}
          {(signup || login) && (
            <Field
              label={login ? 'Username or email' : 'Username'}
              name="handle"
              required
              autoComplete="username"
              minLength={3}
            />
          )}
          {!forgot && (
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete={login ? 'current-password' : 'new-password'}
              required
              minLength={8}
              placeholder="At least 8 characters"
            />
          )}
          {forgot && (
            <button className="textLink" type="button" onClick={() => set('Use recovery code')}>
              Use recovery code
            </button>
          )}
          {login && (
            <button className="textLink" type="button" onClick={() => set('Forgot password')}>
              Forgot password?
            </button>
          )}
        </Form>
      )}
      <button
        className="textLink authChange"
        onClick={() => {
          set(login ? 'Sign up' : 'Log in')
        }}
      >
        {login ? 'Create an account' : 'Already have an account? Log in'}
      </button>
    </Modal>
  )
}
export function NotificationPrompt() {
  const a = useApp()
  const { close, embedded, markHandled } = a.modal
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dismiss = () => {
    if (busy) return
    rememberAlerts(a.me.id, 'off')
    close()
  }
  const allow = async () => {
    markHandled()
    setBusy(true)
    setError('')
    try {
      await updateDeviceAlerts(a, true, 'both')
      close()
      a.toast('Notifications are on.')
    } catch {
      if (Notification.permission !== 'granted') {
        rememberAlerts(a.me.id, 'off')
        close()
        a.toast(
          Notification.permission === 'denied'
            ? 'Notifications are blocked in your browser’s site settings.'
            : 'Notifications are off. You can change this in Settings.',
        )
      } else {
        setError('Couldn’t connect to the notification service. Try again or choose Not now.')
        setBusy(false)
      }
    }
  }
  return (
    <Modal title="Allow notifications?" className="notificationPrompt" close={dismiss}>
      <div className="stack">
        <span className="promptBell">
          <BellRing size={32} />
        </span>
        <p>
          {embedded
            ? 'Open linkingup in a new tab to allow notifications for messages and calls.'
            : supportsPush()
              ? 'Get message and call alerts on this device, even when linkingup is closed.'
              : 'Get message and call alerts while linkingup is open in the background.'}
        </p>
        <small>Alerts can show who contacted you. Message text stays in linkingup.</small>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {embedded ? (
          <a className="primary" href="/" target="_blank" rel="noreferrer" onClick={close}>
            Open linkingup ↗
          </a>
        ) : (
          <button className="primary" disabled={busy} onClick={allow}>
            {busy ? 'Turning on notifications…' : 'Allow notifications'}
          </button>
        )}
        <button className="subtle" disabled={busy} onClick={dismiss}>
          Not now
        </button>
      </div>
    </Modal>
  )
}
function Profile() {
  const a = useApp(),
    m = a.modal,
    u = a.peers[m.id] || m.user,
    me = a.me,
    s = a.server
  if (!u) return null
  const mine = u.id === me.id,
    friend = me.friends.includes(u.id),
    blocked = me.blocked.includes(u.id),
    g = a.games.find((x) => x.id === u.game)
  const change = (op) => a.act('friend', { id: u.id, op }, a.close)
  return (
    <Modal title={mine ? 'My profile' : 'Profile'}>
      <div className="stack publicProfile">
        <Art className="banner" id={u.banner || 'w0'} />
        <Avatar user={u} size={84} />
        <div>
          <h2>
            {u.name} {u.owner && <Crown size={18} className="crown" />}{' '}
            {u.sample && <span className="tag">Sample</span>}
          </h2>
          <small>
            {mine && me.guest ? 'Guest preview' : '@' + u.handle} · {statusText(u.status)}
          </small>
        </div>
        {u.note && <p>{u.note}</p>}
        {u.bio && <p>{u.bio}</p>}
        {a.rooms
          .filter((r) => r.streaming?.includes(u.id))
          .map((r) => (
            <button
              key={r.id}
              className="primary"
              onClick={() => {
                a.close()
                a.call.join(r.id)
              }}
            >
              Join call to watch stream
            </button>
          ))}
        {g && (
          <button className="gameLink" onClick={() => a.open('game', { id: g.id })}>
            <Gamepad2 />
            Playing {g.title}{' '}
            {u.since && <small>{Math.max(0, Math.floor((a.now - u.since) / 60000))}m</small>} <ChevronRight />
          </button>
        )}
        {mine ? (
          <>
            {me.guest && (
              <div className="row">
                <button className="primary" onClick={() => a.auth()}>
                  Sign up
                </button>
                <button className="secondary" onClick={() => a.auth('Log in')}>
                  Log in
                </button>
              </div>
            )}
            <button className="secondary" onClick={() => a.open('settings')}>
              Edit profile
            </button>
          </>
        ) : (
          <>
            <small>
              {u.mutual?.length || 0} mutual friends {u.mutual?.map((x) => a.peers[x]?.name).join(', ')}
            </small>
            {!blocked && (
              <div className="row wrap">
                <button
                  className="primary"
                  onClick={() => a.act('conversation', { users: [u.id] }, (d) => a.chat(d.room))}
                >
                  Message
                </button>
                <button
                  className="secondary"
                  onClick={() =>
                    change(
                      friend
                        ? 'remove'
                        : me.incoming.includes(u.id)
                          ? 'accept'
                          : a.outgoing.includes(u.id)
                            ? 'decline'
                            : 'request',
                    )
                  }
                >
                  {friend
                    ? 'Remove friend'
                    : me.incoming.includes(u.id)
                      ? 'Accept'
                      : a.outgoing.includes(u.id)
                        ? 'Cancel request'
                        : 'Add friend'}
                </button>
              </div>
            )}
            <div className="row wrap">
              <button className="dangerText" onClick={() => change(blocked ? 'unblock' : 'block')}>
                {blocked ? 'Unblock' : 'Block'}
              </button>
              <button className="textLink" onClick={() => a.open('report', { id: u.id })}>
                Report
              </button>
              {s && permit(s, me, 'moderate') && s.owner !== u.id && (
                <button className="secondary" onClick={() => a.open('moderate', { id: u.id })}>
                  Manage member
                </button>
              )}
              {a.room?.owner === me.id && (
                <button
                  className="secondary"
                  onClick={() => a.act('group', { room: a.room.id, remove: u.id }, a.close)}
                >
                  Remove from group
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
function NewChat() {
  const a = useApp(),
    group = a.modal.group,
    [ids, set] = useState([]),
    [name, rename] = useState(group?.name || ''),
    [icon, change] = useState(group?.icon || 'w0'),
    q = a.modal.q || '',
    find = (q) => a.changeModal({ q }, 'memory')
  const list = a.me.friends
    .filter((x) => !group?.users.includes(x))
    .map((x) => a.peers[x])
    .filter((u) => u && words(u.name + ' ' + u.handle, q))
  return (
    <Modal title={group ? 'Edit group' : 'New message'}>
      <Form
        save={group ? 'Save group' : ids.length > 1 ? 'Create group' : 'Start conversation'}
        disabled={!group && !ids.length}
        onSubmit={async () => {
          const result = await api(group ? 'group' : 'conversation', {
            room: group?.id,
            users: ids,
            name,
            icon,
          })
          await a.refresh()
          a.chat(group?.id || result.room)
        }}
      >
        {(group || ids.length > 1) && (
          <>
            <Field label="Group name" value={name} required onChange={(e) => rename(e.target.value)} />
            <ArtPick world value={icon} change={change} />
          </>
        )}
        <SearchBox value={q} onChange={find} placeholder="Find friends" />
        <small>{ids.length} selected · Choose multiple friends for a group</small>
        {list.map((v) => (
          <PersonRow
            key={v.id}
            u={v}
            onClick={() => set(ids.includes(v.id) ? ids.filter((x) => x !== v.id) : [...ids, v.id])}
          >
            <input
              type="checkbox"
              aria-label={'Select ' + v.name}
              checked={ids.includes(v.id)}
              onChange={(e) => set(e.target.checked ? [...ids, v.id] : ids.filter((x) => x !== v.id))}
            />
          </PersonRow>
        ))}
        {!list.length && (
          <button className="textLink" type="button" onClick={() => a.go('friends', { tab: 'Add friend' })}>
            Find more friends
          </button>
        )}
      </Form>
    </Modal>
  )
}
const switches = {
  Privacy: [
    ['friendsOnly', 'Only friends can message me'],
    ['noRequests', 'Disable friend requests'],
    ['activity', 'Show what I’m playing', true],
    ['readReceipts', 'Send read receipts', true],
  ],
  Notifications: [
    ['messages', 'Direct and group messages', true],
    ['mentions', 'Mentions and replies', true],
    ['calls', 'Incoming calls', true],
    ['requests', 'Friend requests', true],
    ['allServers', 'All server messages'],
    ['games', 'New Azza Games releases'],
    ['sound', 'Play notification sounds', true],
    ['desktop', 'Browser notifications'],
  ],
  'Voice & video': [['noise', 'Microphone noise suppression', true]],
  Appearance: [['reduced', 'Reduce motion']],
}
export function SettingsPage() {
  const a = useApp(),
    u = a.me,
    p = u.prefs,
    tab = a.modal.tab || 'Profile',
    change = (tab) => a.changeModal({ tab }),
    [avatar, choose] = useState(u.avatar),
    [banner, cover] = useState(u.banner || 'w0'),
    [devices, list] = useState([]),
    [subscribing, setSubscribing] = useState(false),
    [recovery, saveCode] = useState('')
  const save = (v) => a.act('prefs', v)
  const tabs = [
    'Profile',
    'Account',
    'Appearance',
    'Privacy',
    'Voice & video',
    'Notifications',
    'Blocked',
    'Local time',
    'My bots',
    ...(u.owner ? ['Owner'] : []),
  ]
  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then(list)
      .catch(() => {})
  }, [])
  const logout = async () => {
    await request('/api/auth', { op: 'logout' })
    a.reload()
  }
  return (
    <Modal title="Settings" wide className="settings">
      <div className="settingsGrid">
        <div className="menuList">
          {tabs.map((t) => (
            <button
              className={tab === t ? 'selected' : ''}
              key={t}
              onClick={() =>
                t === 'My bots' ? a.go('bots', { tab: 'My bots' }) : t === 'Owner' ? a.go('owner') : change(t)
              }
            >
              {t}
            </button>
          ))}
          <button onClick={() => (u.guest ? a.auth('Log in') : logout())}>
            {u.guest ? 'Log in' : 'Log out'}
          </button>
        </div>
        <div className="stack">
          <h3>{tab}</h3>
          {tab === 'Profile' && (
            <Form
              onSubmit={async (b) => {
                await api('profile', { ...b, avatar, banner })
                await a.refresh()
                a.close()
              }}
            >
              <ArtPick value={avatar} change={choose} />
              <small>Choose a banner</small>
              <ArtPick value={banner} change={cover} world />
              <Field label="Display name" name="name" defaultValue={u.name} required />
              <Field label="About me">
                <textarea name="bio" defaultValue={u.bio} />
              </Field>
              <Field label="Custom status" name="note" defaultValue={u.note} />
              <Field label="Name colour" type="color" name="color" defaultValue={u.color || '#ab9aff'} />
              <Field label="Status">
                <select value={u.status} onChange={(e) => save({ status: e.target.value })}>
                  {['online', 'idle', 'dnd', 'invisible'].map((x) => (
                    <option key={x} value={x}>
                      {statusText(x)}
                    </option>
                  ))}
                </select>
              </Field>
            </Form>
          )}
          {tab === 'Account' &&
            (u.guest ? (
              <>
                <p>This is a temporary preview. Sign up to save conversations with other people.</p>
                <button className="primary" onClick={() => a.auth()}>
                  Create account
                </button>
                <button className="secondary" onClick={() => a.auth('Log in')}>
                  Log in
                </button>
              </>
            ) : (
              <Form
                onSubmit={async (b) => {
                  await request('/api/account', b)
                  a.reload()
                }}
              >
                <Field label="Username" name="handle" defaultValue={u.handle} required />
                <Field label="Email" type="email" name="email" defaultValue={u.email} required />
                <Field label="New password (optional)" type="password" name="password" minLength={8} />
                <Field label="Current password" type="password" name="current" required />
                <div className="hint stack">
                  <small>
                    Keep a one-time password recovery code offline. It lasts one year or until you generate a
                    replacement.
                  </small>
                  <button
                    className="secondary"
                    type="button"
                    onClick={async (e) => {
                      try {
                        const current = e.target.form.elements.current.value
                        const result = await request('/api/account', { current, recovery: true })
                        saveCode(result.code)
                      } catch (e) {
                        a.toast(e.message)
                      }
                    }}
                  >
                    Generate recovery code
                  </button>
                  {recovery && (
                    <input
                      readOnly
                      value={recovery}
                      aria-label="Recovery code"
                      onFocus={(e) => e.target.select()}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="dangerText"
                  onClick={() => {
                    a.confirm(
                      'Delete account?',
                      'Your conversations and bots cannot be restored.',
                      async () => {
                        const current = prompt('Enter your password to permanently delete your account.')
                        if (!current) throw new Error('Account deletion cancelled.')
                        await request('/api/account', { delete: true, current })
                        a.reload()
                      },
                      'Delete permanently',
                    )
                  }}
                >
                  Delete account
                </button>
              </Form>
            ))}
          {tab === 'Appearance' && (
            <>
              <Field label="Theme">
                <select value={p.theme || 'Dark'} onChange={(e) => save({ theme: e.target.value })}>
                  {options(['Dark', 'Light'])}
                </select>
              </Field>
              <Field label="Accent colour">
                <input
                  type="color"
                  defaultValue={p.accent || '#8565ff'}
                  onBlur={(e) => save({ accent: e.target.value })}
                />
              </Field>
              <Field label="Chat background">
                <select
                  value={p.background || 'Solid'}
                  onChange={(e) => save({ background: e.target.value })}
                >
                  {options(['Solid', 'Stars'])}
                </select>
              </Field>
              <Field label="Message size">
                <select value={p.font || 15} onChange={(e) => save({ font: Number(e.target.value) })}>
                  {[13, 14, 15, 16, 17, 18, 20].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
              <Field label="Language for dates and times">
                <select value={p.language || 'en'} onChange={(e) => save({ language: e.target.value })}>
                  {options(['en', 'en-AU', 'en-GB', 'fr', 'es', 'it', 'de', 'ja', 'zh', 'ko', 'pt'])}
                </select>
              </Field>
            </>
          )}
          {tab === 'Voice & video' &&
            [
              ['audioinput', 'mic', 'Microphone'],
              ['audiooutput', 'speaker', 'Speaker'],
              ['videoinput', 'camera', 'Camera'],
            ].map(([type, k, label]) => (
              <Field label={label} key={k}>
                <select value={p[k] || ''} onChange={(e) => save({ [k]: e.target.value })}>
                  <option value="">Device default</option>
                  {devices
                    .filter((d) => d.kind === type && d.deviceId)
                    .map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || label + ' ' + (i + 1)}
                      </option>
                    ))}
                </select>
              </Field>
            ))}
          {switches[tab]
            ?.filter(([key]) => key !== 'desktop' || window.top === window.self)
            .map(([k, label, d]) => (
              <CheckRow
                key={k}
                label={label}
                value={p[k] ?? d}
                help={k === 'desktop' ? 'Show alerts while linkingup is open in the background.' : undefined}
                change={async (value) => {
                  if (
                    k === 'desktop' &&
                    value &&
                    (!window.Notification || (await Notification.requestPermission()) !== 'granted')
                  )
                    return a.toast('Enable notifications in browser settings.')
                  save({ [k]: value })
                }}
              />
            ))}
          {tab === 'Notifications' &&
            !u.guest &&
            (window.top !== window.self ? (
              <a
                className="textLink"
                href="/#/friends?modal=settings&section=Notifications"
                target="_blank"
                rel="noreferrer"
              >
                Open linkingup to enable device alerts ↗
              </a>
            ) : (
              [
                ['messages', 'Message alerts on this device', a.messagePush, 'sender'],
                ['calls', 'Call alerts on this device', a.callPush, 'caller'],
              ].map(([kind, label, enabled, person]) => (
                <CheckRow
                  key={kind}
                  label={label}
                  value={enabled}
                  disabled={subscribing}
                  help={
                    subscribing
                      ? 'Updating…'
                      : 'Show the ' +
                        person +
                        '’s name even when this tab is closed. Requires notification permission.'
                  }
                  change={async (on) => {
                    setSubscribing(true)
                    try {
                      await updateDeviceAlerts(a, on, kind)
                    } catch (error) {
                      a.toast(error.message)
                    } finally {
                      setSubscribing(false)
                    }
                  }}
                />
              ))
            ))}
          {tab === 'Notifications' && (
            <Field label="Notification tone">
              <select
                value={p.tone || 'Chime'}
                onChange={(e) => {
                  save({ tone: e.target.value })
                  chime({ tone: e.target.value })
                }}
              >
                {options(['Chime', 'Pop', 'Ping'])}
              </select>
            </Field>
          )}
          {tab === 'Blocked' &&
            (u.blocked.length ? (
              u.blocked.map((id) => (
                <PersonRow key={id} u={a.peers[id]}>
                  <button className="secondary" onClick={() => a.act('friend', { op: 'unblock', id })}>
                    Unblock
                  </button>
                </PersonRow>
              ))
            ) : (
              <p>No blocked users.</p>
            ))}
          {tab === 'Local time' && (
            <>
              <h2>{zone}</h2>
              <p>{new Date(a.now).toLocaleString(p.language || undefined)}</p>
              <p>
                Weekly creations refresh at local midnight on Monday. Changing zones can’t trigger an early
                reset.
              </p>
              <small>Next reset · {new Date(u.reset).toLocaleString()}</small>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
export function Accounts() {
  const a = useApp(),
    C = { auth: Auth, settings: SettingsPage, profile: Profile, newChat: NewChat }[a.modal.type]
  return <C />
}
export function Owner() {
  const a = useApp(),
    q = a.where.q || '',
    set = (q) => a.select({ q }, 'memory'),
    [data, update] = useRemote('admin')
  const run = async (b) => {
    try {
      update(await api('admin', b))
    } catch (e) {
      a.toast(e.message)
    }
  }
  return (
    <>
      <PageTop title="Owner panel" />
      <div className="scroll">
        <div className="inner stack">
          <h2>Bot creation access</h2>
          <SearchBox value={q} onChange={set} placeholder="Search users" />
          {data?.users
            .filter((u) => words(u.name + u.handle, q))
            .map((u) => (
              <div className="card stack" key={u.id}>
                <PersonRow
                  u={u}
                  desc={u.unlimited ? 'Unlimited' : Math.max(0, 3 - u.used) + ' of 3 remaining'}
                />
                {!u.owner && (
                  <div className="row wrap">
                    <button
                      className="primary"
                      onClick={() => run({ id: u.id, op: u.unlimited ? 'revoke' : 'grant' })}
                    >
                      {u.unlimited ? 'Remove unlimited' : 'Grant unlimited'}
                    </button>
                    <button className="secondary" onClick={() => run({ id: u.id, op: 'reset' })}>
                      Reset weekly limit
                    </button>
                  </div>
                )}
                <details open={a.where.history === u.id}>
                  <summary
                    onClick={(e) => {
                      e.preventDefault()
                      a.select({ history: a.where.history === u.id ? null : u.id })
                    }}
                  >
                    Creation history · {u.history.length}
                  </summary>
                  {u.history.map((h) => (
                    <p key={h.id}>
                      {h.name} · {new Date(h.at).toLocaleString()}
                    </p>
                  ))}
                </details>
              </div>
            ))}
          <h2>Reports</h2>
          {data?.reports.map((r) => (
            <div className="card stack" key={r.id}>
              <p>{r.why}</p>
              <small>{r.target}</small>
              <button className="secondary" onClick={() => run({ op: 'resolve', id: r.id })}>
                Resolve
              </button>
              {a.bots.some((b) => !b.builtin && b.id === r.target) && (
                <button className="dangerText" onClick={() => run({ op: 'resolve', id: r.id, hide: true })}>
                  Disable bot
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
