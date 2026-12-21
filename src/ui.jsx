import { covers } from './covers.js'
import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { X, Search, Upload, LoaderCircle, Star } from 'lucide-react'
export const Context = createContext(null),
  useApp = () => useContext(Context)
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const tzTime = (at, locale) =>
  new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
export const ago = (at, now = Date.now()) => {
  let n = Math.max(0, (now - at) / 60000)
  return n < 1
    ? 'now'
    : n < 60
      ? Math.floor(n) + 'm'
      : n < 1440
        ? Math.floor(n / 60) + 'h'
        : n < 10080
          ? Math.floor(n / 1440) + 'd'
          : new Date(at).toLocaleDateString()
}
export const duration = (sec) =>
  !sec
    ? '0m'
    : sec < 60
      ? Math.floor(sec) + 's'
      : sec < 3600
        ? Math.floor(sec / 60) + 'm'
        : Math.floor(sec / 3600) + 'h ' + Math.floor((sec % 3600) / 60) + 'm'
export const countdown = (ms) =>
  Math.floor(ms / 86400000) +
  'd ' +
  Math.floor((ms / 3600000) % 24) +
  'h ' +
  Math.floor((ms / 60000) % 60) +
  'm'
export const title = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
export const options = (list) =>
  list.map((v) => (
    <option key={v} value={v}>
      {title(v)}
    </option>
  ))
export const words = (str, q) => str.toLowerCase().includes(q.toLowerCase().trim())
export const fileUrl = (id) => '/files/' + encodeURIComponent(id)
export const roomName = (r, a) => (r?.kind === 'dm' ? other(r, a)?.name || 'Former member' : r?.name)
export const other = (r, a) => a?.peers[r?.users?.find((id) => id !== a.me.id)]
export const isActive = (s) => ['idle', 'online', 'dnd'].includes(s)
export const permit = (s, me, perm = 'manage') =>
  s &&
  (s.owner === me.id ||
    s.assign[me.id] === 'Administrator' ||
    s.roles[s.assign[me.id]]?.permissions.includes(perm))
export const statusText = (s) =>
  ({ dnd: 'Do not disturb', online: 'Online', offline: 'Offline', idle: 'Idle', invisible: 'Invisible' })[
    s
  ] || 'Offline'
export async function request(path, data) {
  const file = data instanceof FormData
  const res = await fetch(path, {
    method: data ? 'POST' : 'GET',
    headers: data ? { 'X-Linkingup': '1', ...(!file && { 'Content-Type': 'application/json' }) } : {},
    body: data ? (file ? data : JSON.stringify(data)) : undefined,
  })
  if (res.status === 401 && !res.headers.get('content-type')?.includes('application/json')) {
    location.reload()
    throw new Error('Your private session has expired.')
  }
  const result = await res.json()
  if (!res.ok) throw Object.assign(new Error(result.error || 'Unable to connect.'), { status: res.status })
  return result
}
export const api = (op, data = {}) => request('/api/do/' + op, data)
export const upload = (file) => {
  const fd = new FormData()
  fd.append('file', file)
  return request('/api/file', fd)
}
export function useRemote(op, b = {}, watch = '') {
  const [state, set] = useState(null),
    a = useApp(),
    key = JSON.stringify(b)
  useEffect(() => {
    let live = true
    const t = setTimeout(
      () =>
        api(op, b)
          .then((v) => {
            if (live) set(v)
          })
          .catch((e) => a.toast(e.message)),
      100,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [op, key, watch])
  return [state, set]
}
export const Icon = ({ icon: I, label, className = '', size = 20, ...props }) => (
  <button className={'icon ' + className} type="button" title={label} aria-label={label} {...props}>
    <I size={size} />
  </button>
)
export function Art({ id = '', className = '', style = {}, label }) {
  const match = /^([awg])(\d{1,2})$/.exec(id),
    n = match?.[1] === 'a' ? 4 : match?.[1] === 'g' ? 5 : 3,
    k = Number(match?.[2])
  const url = match
    ? n === 5
      ? '/art/covers.webp'
      : n === 4
        ? '/art/faces.webp'
        : '/art/worlds.webp'
    : id === 'realm'
      ? '/art/realm.webp'
      : id
        ? fileUrl(id)
        : ''
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      className={'art ' + (match ? 'atlas ' : '') + className}
      style={{
        backgroundImage: url ? 'url("' + url + '")' : undefined,
        ...(match && {
          backgroundSize: n * 100 + '% ' + n * 100 + '%',
          backgroundPosition: ((k % n) * 100) / (n - 1) + '% ' + (Math.floor(k / n) * 100) / (n - 1) + '%',
        }),
        ...style,
      }}
    />
  )
}
export function Avatar({ user, src, status, size = 40, square = false, className = '', onClick }) {
  const Tag = onClick ? 'button' : 'span',
    dot = status === false ? '' : status || user?.status
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      aria-label={onClick ? 'View ' + user?.name : undefined}
      className={'avatar ' + className + (square ? ' square' : '')}
      style={{ width: size, height: size }}
      onClick={onClick}
    >
      <Art id={src || user?.avatar || 'a14'} />
      {dot && <i className={'dot ' + dot} title={statusText(dot)} />}
    </Tag>
  )
}
export function SearchBox({ value, onChange, placeholder = 'Search', autoFocus = false, children }) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? <Icon icon={X} label="Clear" size={15} onClick={() => onChange('')} /> : children}
    </label>
  )
}
export function Modal({ title, children, wide = false, close, foot, className = '' }) {
  const a = useApp(),
    ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (!d.open) d.showModal()
    document.activeElement?.blur()
    d.querySelector('[autofocus]')?.focus()
    return () => {
      d.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={(wide ? 'wide ' : '') + className}
      onCancel={(e) => {
        e.preventDefault()
        ;(close || a.close)()
      }}
      onClick={(e) => {
        if (e.target === ref.current) (close || a.close)()
      }}
    >
      <div className="modalContent">
        <header>
          <h2>{title}</h2>
          <Icon icon={X} label="Close" onClick={close || a.close} />
        </header>
        <div className="modalScroll">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </dialog>
  )
}
export function Field({ label, children, help, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children || <input {...props} />}
      {help && <small>{help}</small>}
    </label>
  )
}
export function CheckRow({ label, value, change, help, disabled }) {
  return (
    <label className="toggleRow">
      <span>
        {label}
        {help && <small>{help}</small>}
      </span>
      <input
        role="switch"
        type="checkbox"
        disabled={disabled}
        checked={!!value}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  )
}
export function Tabs({ tabs, active, change }) {
  return (
    <div className="tabs">
      {tabs.map((tab) => (
        <button
          type="button"
          key={tab}
          className={tab === active ? 'chosen' : ''}
          onClick={() => change(tab)}
        >
          {tab}
        </button>
      ))}
    </div>
  )
}
export function Empty({ icon: I = Search, title, children }) {
  return (
    <div className="empty">
      <I size={32} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
export function Form({ onSubmit, children, save = 'Save changes', className = '', reset, disabled, foot }) {
  const [busy, set] = useState(false),
    [err, error] = useState('')
  return (
    <form
      className={'form ' + className}
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        error('')
        set(true)
        try {
          await onSubmit(Object.fromEntries(new FormData(e.currentTarget)))
        } catch (e) {
          error(e.message)
        } finally {
          set(false)
        }
      }}
    >
      {children}
      {err && (
        <div className="error" role="alert">
          {err}
        </div>
      )}
      {save && (
        <div className="row spread">
          {foot || <span />}
          <button disabled={busy || disabled} className="primary" type="submit">
            {busy ? <LoaderCircle size={18} /> : save}
          </button>
        </div>
      )}
    </form>
  )
}
export function ArtPick({ value, change, world = false, allowUpload = true }) {
  const a = useApp(),
    items = Array.from({ length: world ? 9 : 16 }, (_, i) => (world ? 'w' : 'a') + i)
  if (value && !items.includes(value)) items.push(value)
  return (
    <div className="artpick">
      {items.map((id) => (
        <button
          type="button"
          key={id}
          className={value === id ? 'picked' : ''}
          onClick={() => change(id)}
          aria-label={'Choose ' + id}
        >
          <Art id={id} />
        </button>
      ))}
      {allowUpload && (
        <label className="button upload">
          <Upload size={17} />
          <input
            hidden
            type="file"
            accept="image/*"
            onChange={async (e) => {
              try {
                if (e.target.files[0]) change((await upload(e.target.files[0])).id)
              } catch (e) {
                a.toast(e.message)
              }
            }}
          />
        </label>
      )}
    </div>
  )
}
export function PersonRow({ u, desc, children, onClick }) {
  const a = useApp()
  if (!u) return null
  return (
    <div className="personrow">
      <button
        type="button"
        className="row grow"
        onClick={onClick || (() => a.open('profile', { id: u.id, user: u }))}
      >
        <Avatar user={u} />
        <div className="grow">
          <b>{u.name}</b>
          <small>{desc || '@' + u.handle}</small>
        </div>
      </button>
      {children}
    </div>
  )
}
export const Section = ({ label, children }) => (
  <div className="sectionLabel">
    {label}
    {children}
  </div>
)
export function GameArt({ game, className = '' }) {
  const idx = covers.indexOf(game?.id),
    art =
      game?.id === 'blockworld'
        ? 'realm'
        : idx >= 0
          ? 'g' + idx
          : 'w' + ((game?.title.charCodeAt(0) || 0) % 9)
  return (
    <span className={'gameArt ' + className}>
      {game?.image ? <img src={game.image} alt="" /> : <Art id={art} />}
    </span>
  )
}
export function Review({ target, game = false }) {
  const a = useApp(),
    [stars, set] = useState(5),
    ratings = target.reviews || []
  return (
    <div className="stack">
      <h3>Reviews · {ratings.length}</h3>
      {ratings.map((v) => (
        <p key={v.id}>
          <b>{v.name}</b> · {'★'.repeat(v.stars)} {v.text}
        </p>
      ))}
      <Form
        save="Post review"
        onSubmit={async (b) => {
          await api('rate', { ...b, stars, [game ? 'game' : 'id']: target.id })
          await a.refresh()
          a.toast('Review saved')
        }}
      >
        <div className="row">
          {[1, 2, 3, 4, 5].map((n) => (
            <button type="button" key={n} aria-label={n + ' stars'} onClick={() => set(n)}>
              <Star size={20} color="#ffc75e" fill={n <= stars ? '#ffc75e' : 'none'} />
            </button>
          ))}
        </div>
        <input placeholder="Share your thoughts" name="text" maxLength={400} />
      </Form>
    </div>
  )
}
