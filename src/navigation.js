import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { botTypes, categories } from '../shared.js'
import { api, permit } from './ui.jsx'

// Only navigation identifiers go in a URL. Queries, drafts, message bodies,
// callbacks and invitation/recovery credentials never go in history.state.
const tabs = {
  friends: ['All', 'Online', 'Pending', 'Add friend'],
  games: [
    'All games',
    'Favourites',
    'Recently played',
    'Multiplayer',
    'Friends playing',
    'New releases',
    'My stats',
  ],
  bots: ['Featured', 'My bots', 'Popular', 'Newest', ...botTypes],
  discover: ['Popular', 'Newest', 'Featured'],
  settings: [
    'Profile',
    'Account',
    'Appearance',
    'Privacy',
    'Voice & video',
    'Notifications',
    'Blocked',
    'Local time',
  ],
  addServer: ['Create', 'Join'],
  serverSettings: ['Overview', 'Members', 'Edit', 'Invite', 'Emoji', 'Roles', 'Bots', 'Moderation log'],
  auth: ['Sign up', 'Log in', 'Forgot password', 'Use recovery code'],
}
const pages = ['chat', 'friends', 'games', 'bots', 'editor', 'discover', 'owner']
const dialogs = [
  'settings',
  'auth',
  'profile',
  'alerts',
  'newChat',
  'addServer',
  'serverSettings',
  'game',
  'bot',
  'options',
  'search',
  'globalSearch',
  'media',
  'files',
  'pins',
  'links',
]
const roomDialogs = [
  'options',
  'search',
  'media',
  'files',
  'pins',
  'links',
  'message',
  'channel',
  'serverSettings',
  'moderate',
]
const tabFor = (key, value) => (tabs[key]?.includes(value) ? value : tabs[key]?.[0])
const base = () => (location.pathname === '/embed' ? '/embed' : '/') + location.search
const blank = (where) => ({ where, drawer: false, modal: null })
const home = (d) => {
  const last = localStorage.getItem('chat.' + d.me.id)
  const r = d.rooms.find((r) => r.id === last) || d.rooms.find((r) => !r.server) || d.rooms[0]
  return blank(r ? { page: 'chat', id: r.id } : { page: 'friends', tab: 'Add friend' })
}

function fragment({ where: w, modal: m, drawer, game, call }) {
  const params = new URLSearchParams()
  if (w.copy) params.set('copy', w.copy)
  if (w.tab && w.tab !== tabs[w.page]?.[0]) params.set('tab', w.tab)
  if (w.category) params.set('category', w.category)
  if (w.details != null) params.set('details', Number(w.details))
  if (w.jump) params.set('message', w.jump)
  if (w.rule) params.set('rule', w.rule)
  if (w.appearance) params.set('appearance', '1')
  if (w.history) params.set('history', w.history)
  if (w.q) params.set('filter', '1')
  if (w.sidebar) params.set('find', '1')
  if (w.collapsed) params.set('members', 'hidden')
  if (w.picker) params.set('picker', w.picker)
  if (w.compose) params.set(w.compose.mode, w.compose.item.id)
  if (drawer) params.set('nav', '1')
  if (game) params.set('playing', game)
  if (call) params.set('call', '1')
  if (m) {
    params.set('modal', m.type)
    const target = m.id || m.item?.id || m.group?.id || m.forward || m.game?.id
    if (target) params.set('target', target)
    if (m.friends) params.set('friends', '1')
    if (m.leaders) params.set('scores', '1')
    if (m.tab && m.tab !== tabs[m.type]?.[0]) params.set('section', m.tab)
  }
  return '#/' + w.page + (w.id ? '/' + encodeURIComponent(w.id) : '') + (params.size ? '?' + params : '')
}

function parse(d) {
  if (!location.hash.startsWith('#/')) return home(d)
  const [path, query] = location.hash.slice(2).split('?')
  const [page, id] = path.split('/')
  if (!pages.includes(page)) return home(d)
  const params = new URLSearchParams(query)
  const where = { page, tab: tabFor(page, params.get('tab')) }
  if (page === 'chat' || page === 'editor') where.id = id
  if (page === 'owner' && params.has('history')) where.history = params.get('history')
  if (page === 'editor') {
    where.appearance = params.has('appearance')
    where.copy = params.get('copy') || undefined
    where.rule = Number(params.get('rule')) || 0
  }
  if (page === 'chat') {
    where.collapsed = params.get('members') === 'hidden'
    if (['Emoji', 'GIFs', 'Stickers', 'add'].includes(params.get('picker')))
      where.picker = params.get('picker')
    if (params.has('details')) where.details = params.get('details') === '1'
    if (/^[\w-]+$/.test(params.get('message') || '')) where.jump = params.get('message')
  }
  if (page === 'discover' && categories.includes(params.get('category')))
    where.category = params.get('category')
  const v = blank(where)
  v.drawer = params.get('nav') === '1' && innerWidth <= 870
  const type = params.get('modal')
  if (dialogs.includes(type)) {
    const target = params.get('target')
    const m = { type, tab: tabFor(type, params.get('section')) }
    if (['profile', 'bot', 'game'].includes(type)) m.id = target
    if (type === 'game') {
      m.friends = params.has('friends')
      m.leaders = params.has('scores')
    }
    if (type === 'newChat' && target) m.group = d.rooms.find((r) => r.id === target && r.owner === d.me.id)
    v.modal = m
  }
  return v
}

// Recheck membership and privileges against live state, including on Forward.
function valid(view, d) {
  const { where: w, modal: m } = view
  const room = w.page === 'chat' && d.rooms.find((r) => r.id === w.id)
  const server = room?.server && d.servers.find((s) => s.id === room.server)
  if ((w.page === 'chat' && !room) || (w.page === 'owner' && !d.me.owner)) return home(d)
  if (
    w.page === 'editor' &&
    (w.id || w.copy) &&
    !d.bots.some((b) => b.id === (w.id || w.copy) && b.owner === d.me.id)
  )
    return blank({ page: 'bots', tab: 'My bots' })
  if (
    m &&
    ((roomDialogs.includes(m.type) && !room) ||
      (['serverSettings', 'channel', 'moderate'].includes(m.type) && !room?.server) ||
      (m.type === 'channel' && !permit(server, d.me, 'channels')) ||
      (m.type === 'moderate' && (!permit(server, d.me, 'moderate') || !server.users.includes(m.id))) ||
      (m.group && !d.rooms.some((r) => r.id === m.group.id && r.owner === d.me.id)) ||
      (m.type === 'profile' && !Object.hasOwn(d.peers, m.id) && !m.user) ||
      (m.type === 'game' && !d.games.some((g) => g.id === m.id)) ||
      (m.type === 'bot' && !m.item && !d.bots.some((b) => b.id === m.id)))
  )
    return { ...view, modal: null }
  return view
}

export function useNavigation(data, refresh, toast) {
  const [view, setView] = useState(blank({ page: 'chat' }))
  const current = useRef(null),
    entries = useRef(new Map()),
    live = useRef()
  live.current = data
  // Scroll positions are specific to a history entry, even between visits
  // to the same page. The feed handles its own async message loading.
  const scrolls = useRef(new Map())
  const capture = () => {
    const key = current.current?.state.key
    if (!key) return
    const offsets = {}
    for (const name of ['scroll', 'modalScroll', 'sidebarScroll', 'details', 'feed']) {
      const el = document.querySelector('.' + name)
      if (el && (name !== 'feed' || el.scrollTop < el.scrollHeight - el.clientHeight - 85))
        offsets[name] = el.scrollTop
    }
    scrolls.current.set(key, offsets)
  }
  const [restoring, restored] = useState(null)
  useLayoutEffect(() => {
    if (!restoring || restoring.key !== current.current?.state.key) return
    const positions = scrolls.current.get(restoring.key)
    if (!positions) return
    for (const [name, top] of Object.entries(positions)) {
      const el = document.querySelector('.' + name)
      if (el) el.scrollTop = top
    }
  }, [restoring])
  function remember(entry) {
    current.current = entry
    const cache = entries.current
    cache.set(entry.state.key, entry)
    if (cache.size > 100) {
      const oldest = cache.keys().next().value
      cache.delete(oldest)
      scrolls.current.delete(oldest)
    }
    setView(entry.view)
  }
  function write(next, mode = 'push', d = live.current) {
    const previous = current.current
    const hash = fragment(next)
    if (mode === 'push' && hash === previous?.state.hash) return
    const push = mode === 'push'
    if (push) capture()
    const directModal = previous?.view.modal && !previous.state.depth
    const state = {
      key: push || !previous ? crypto.randomUUID() : previous.state.key,
      hash,
      user: d.me.id,
      depth: next.modal && !directModal ? (previous?.state.depth || 0) + Number(push) : 0,
      parent: push ? previous?.state.key : previous?.state.parent,
    }
    if (push) history.pushState({ linkingup: state }, '', base() + hash)
    else history.replaceState({ linkingup: state }, '', base() + hash)
    remember({ state, view: next })
  }
  function restore(d) {
    const state = history.state?.linkingup
    const owned = state?.user === d.me.id && state.hash === location.hash
    const saved = owned && entries.current.get(state.key)
    const next = valid(saved?.view || (state && !owned ? home(d) : parse(d)), d)
    if (owned && fragment(next) === state.hash) {
      remember({ state, view: next })
      restored(state)
    } else {
      current.current = null
      write(next, 'replace', d)
    }
  }
  // Links which perform a one-time operation are consumed on arrival only.
  // Traversal restores the resulting screen, never the operation.
  async function start(d) {
    const [kind, token] = location.hash.slice(1).split('/')
    const owner = location.pathname === '/owner' && !kind
    if (!owner && !['invite', 'reset', 'bot'].includes(kind)) return restore(d)
    const first = home(d)
    write(first, 'replace', d)
    const startKey = current.current.state.key
    let modal
    if (owner) {
      if (d.me.owner) return write(blank({ page: 'owner' }), 'replace', d)
      modal = d.me.guest ? { type: 'auth', tab: 'Sign up', ownerSetup: true } : { type: 'ownerSetup' }
    } else if (kind === 'reset') modal = { type: 'auth', tab: 'Reset password', token }
    else if (kind === 'invite') {
      if (d.me.guest) modal = { type: 'auth', tab: 'Sign up', invite: token }
      else {
        const v = await api('server', { op: 'join', invite: token })
        const latest = await refresh()
        if (startKey === current.current.state.key)
          write(blank({ page: 'chat', id: v.room }), 'replace', latest)
        return
      }
    } else {
      const item = await api('lookup', { token })
      modal = { type: 'bot', id: item.id, item }
    }
    if (startKey === current.current.state.key) write({ ...first, modal }, 'push', d)
  }
  useEffect(() => {
    const pop = () => {
      if (!live.current || !current.current) return
      capture()
      if (!history.state?.linkingup && /^#(reset|invite|bot)\//.test(location.hash)) {
        current.current = null
        start(live.current).catch((e) => toast(e.message))
      } else restore(live.current)
    }
    // The hash listener also handles pasting another link into the same tab.
    const hash = () => {
      if (live.current && current.current && location.hash !== current.current.state.hash) pop()
    }
    const scrolling = history.scrollRestoration
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', pop)
    window.addEventListener('hashchange', hash)
    return () => {
      history.scrollRestoration = scrolling
      window.removeEventListener('popstate', pop)
      window.removeEventListener('hashchange', hash)
    }
  }, [])
  useEffect(() => {
    if (!data || !current.current) return
    const checked = valid(current.current.view, data)
    if (checked !== current.current.view) write(checked, 'replace')
  }, [data])
  useEffect(() => {
    if (data && view.where.page === 'chat' && view.where.id)
      localStorage.setItem('chat.' + data.me.id, view.where.id)
  }, [data?.me.id, view.where.id, view.where.page])
  function go(page, opts = {}, replace = false) {
    const v = current.current.view
    const next = blank({ page, ...opts })
    if (
      v.drawer &&
      !v.modal &&
      fragment(next) === entries.current.get(current.current.state.parent)?.state.hash
    )
      return history.back()
    write(next, replace || (v.drawer && !v.modal) ? 'replace' : 'push')
  }
  function open(type, opts = {}) {
    const v = current.current.view
    write({ ...v, modal: { type, ...opts } })
  }
  function close() {
    const { state, view: v } = current.current
    if (!v.modal || view.modal !== v.modal) return
    if (state.depth && state.depth < history.length) history.go(-state.depth)
    else write({ ...v, modal: null }, 'replace')
  }
  function update(field, patch, mode) {
    const v = current.current.view
    if (!v[field] || (field === 'modal' && view.modal !== v.modal)) return
    const next = { ...v, [field]: { ...v[field], ...patch } }
    if (mode === 'dismiss') {
      const parent = entries.current.get(current.current.state.parent)
      if (parent?.state.hash === fragment(next)) return history.back()
      return write(next, 'replace')
    }
    if (mode === 'memory') {
      // One entry per search, regardless of how many characters were typed.
      if (fragment(next) === current.current.state.hash)
        remember({ state: current.current.state, view: next })
      else write(next)
    } else write(next, mode)
  }
  function layer(key, value) {
    const { state, view: v } = current.current
    if (v[key] === value) return
    const next = { ...v, [key]: value }
    if (key === 'game' && value) next.modal = null
    if (!value && entries.current.get(state.parent)?.state.hash === fragment(next)) history.back()
    else write(next)
  }
  function endLayer(key, id) {
    const entry = current.current
    if (!entry || !id) return
    // Closing a live session invalidates all its old full-size views.
    // Traversing to them must not turn the camera on or start another game.
    for (const saved of entries.current.values()) {
      if (saved.view[key] === id) saved.view = { ...saved.view, [key]: undefined }
    }
    const hash = fragment(entry.view)
    if (hash === entry.state.hash) return
    const parent = entries.current.get(entry.state.parent)
    if (parent?.state.hash === hash) history.back()
    else write(entry.view, 'replace')
  }
  function compose(mode, item) {
    const v = current.current.view
    write(
      { ...v, where: { ...v.where, compose: { mode, item }, picker: '' }, modal: null },
      v.modal ? 'replace' : 'push',
    )
  }
  function reload() {
    const m = current.current.view.modal
    const url = m?.ownerSetup ? '/owner' : m?.invite ? '/#invite/' + encodeURIComponent(m.invite) : base()
    history.replaceState(null, '', url)
    location.reload()
  }
  return {
    ...(data && current.current ? valid(view, data) : view),
    ready: !!current.current,
    feedOffset:
      restoring?.key === current.current?.state.key ? scrolls.current.get(restoring?.key)?.feed : undefined,
    start,
    open,
    close,
    go,
    reload,
    layer,
    endLayer,
    compose,
    select: (patch, mode) => update('where', patch, mode),
    changeModal: (patch, mode) => update('modal', patch, mode),
    setDrawer: (value) => layer('drawer', value),
  }
}
