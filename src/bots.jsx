import { useState } from 'react'
import {
  Bot,
  Plus,
  GripVertical,
  ArrowDown,
  ArrowUp,
  Trash2,
  Pencil,
  Play,
  X,
  ArrowLeft,
  Infinity as Unlimited,
} from 'lucide-react'
import {
  useApp,
  api,
  Modal,
  Icon,
  Avatar,
  SearchBox,
  Art,
  ArtPick,
  Field,
  Empty,
  Review,
  Tabs,
  permit,
  words,
  options,
  countdown,
  title,
} from './ui.jsx'
import { PageTop } from './accounts.jsx'
import { actions, conditions, triggers, botTypes, templates, rule } from '../shared.js'

const free = (u) => !!(u.owner || u.unlimited),
  left = (u) => Math.max(0, 3 - u.used)
function Quota() {
  const a = useApp(),
    u = a.me
  return (
    <div className="quota">
      <div className="grow">
        <h3>{free(u) ? 'Unlimited bot creations' : left(u) + ' of 3 creations remaining'}</h3>
        <small>
          {free(u)
            ? 'Your account has unlimited access.'
            : 'Monday at local midnight · Resets in ' + countdown(Math.max(0, u.reset - a.now))}
        </small>
      </div>
      {free(u) ? (
        <Unlimited size={28} />
      ) : (
        <div className="row">
          {[1, 2, 3].map((n) => (
            <i key={n} className={n <= left(u) ? 'full' : ''} />
          ))}
        </div>
      )}
    </div>
  )
}
export function Bots() {
  const a = useApp(),
    u = a.me,
    tab = a.where.tab || 'Featured',
    change = (tab) => a.select({ tab }),
    q = a.where.q || '',
    set = (q) => a.select({ q }, 'memory')
  const list = a.bots.filter(
    (b) =>
      words([b.name, b.author, b.desc, b.category, b.commands.join()].join(' '), q) &&
      (tab === 'My bots'
        ? b.owner === u.id
        : b.visibility === 'public' &&
          (['Featured', 'Popular', 'Newest'].includes(tab) || b.category === tab)),
  )
  if (tab === 'Popular') list.sort((x, y) => y.count - x.count)
  if (tab === 'Newest') list.sort((x, y) => (y.updated || 0) - (x.updated || 0))
  return (
    <>
      <PageTop title="Bot Store">
        <button disabled={!free(u) && !left(u)} className="primary small" onClick={() => a.go('editor')}>
          <Plus size={16} />
          Create bot
        </button>
      </PageTop>
      <div className="scroll">
        <div className="inner stack">
          <Quota />
          {u.guest && (
            <p className="hint">
              Preview bots stay in this sandbox.{' '}
              <button className="textLink" onClick={() => a.auth()}>
                Sign up
              </button>{' '}
              to publish for everyone.
            </p>
          )}
          <div className="row spread wrap">
            <h2>Explore bots</h2>
            <SearchBox value={q} onChange={set} placeholder="Search bots and commands" />
          </div>
          <Tabs
            tabs={['Featured', 'My bots', 'Popular', 'Newest', ...botTypes]}
            active={tab}
            change={change}
          />
          <div className="cards">
            {list.map((b) => (
              <div key={b.id} className="card botCard stack">
                <button className="stack grow" onClick={() => a.open('bot', { id: b.id })}>
                  <div className="row">
                    <Avatar src={b.avatar} size={52} square />
                    <div>
                      <h3>{b.name}</h3>
                      <small>
                        {b.category} · {b.author}
                      </small>
                    </div>
                  </div>
                  <p>{b.desc || b.note || b.commands.map((c) => '/' + c).join(' ')}</p>
                </button>
                <small>
                  {b.count} servers{' '}
                  {b.reviews.length
                    ? ' · ★ ' + (b.reviews.reduce((s, r) => s + r.stars, 0) / b.reviews.length).toFixed(1)
                    : ''}
                  {b.owner === u.id
                    ? ' · ' + (b.paused ? 'Paused' : b.visibility) + ' · ' + (b.uses || 0) + ' runs'
                    : ''}
                </small>
                <div className="row">
                  <button className="secondary grow" onClick={() => a.open('bot', { id: b.id })}>
                    {b.visibility === 'draft' ? 'Details' : 'Add to server'}
                  </button>
                  {b.owner === u.id && (
                    <Icon icon={Pencil} label="Edit bot" onClick={() => a.go('editor', { id: b.id })} />
                  )}
                </div>
              </div>
            ))}
          </div>
          {!list.length && (
            <Empty icon={Bot} title="No matching bots">
              <button className="secondary" onClick={() => a.go('editor')}>
                Create a bot
              </button>
            </Empty>
          )}
        </div>
      </div>
    </>
  )
}
export function BotModal() {
  const a = useApp(),
    b = a.bots.find((b) => b.id === a.modal.id) || a.modal.item
  if (!b) return <Modal title="Bot unavailable" />
  const mine = b.owner === a.me.id
  const servers = a.servers.filter((s) => permit(s, a.me, 'bots'))
  const url = location.origin + '/#bot/' + (b.token || a.modal.item?.token)
  return (
    <Modal title={b.name}>
      <div className="stack">
        {b.banner && <Art id={b.banner} className="banner" />}
        <div className="row">
          <Avatar src={b.avatar} size={64} square />
          <div>
            <h3>{b.name}</h3>
            <small>
              by {b.author} · {b.count} servers
            </small>
          </div>
        </div>
        <p>{b.desc || b.note}</p>
        {b.id === 'ai' && !a.ai && <p className="hint">This host has no AI model connected.</p>}
        <div className="row wrap">
          {b.commands.map((c) => (
            <span className="tag" key={c}>
              /{c}
            </span>
          ))}
        </div>
        <small>
          Receives server events ·{' '}
          {b.perms?.length ? 'Additional permissions: ' + b.perms.join(', ') : 'Can post messages'}
        </small>
        {mine && (
          <>
            <div className="row wrap">
              <button className="secondary" onClick={() => a.go('editor', { id: b.id })}>
                Edit
              </button>
              <button className="secondary" onClick={() => a.go('editor', { copy: b.id })}>
                Duplicate
              </button>
              <button className="secondary" onClick={() => a.act('bot', { id: b.id, op: 'pause' })}>
                {b.paused ? 'Resume' : 'Pause'}
              </button>
              <button
                className="dangerText"
                onClick={() =>
                  a.confirm(
                    'Delete bot?',
                    'This removes it from all servers. Your weekly allowance stays the same.',
                    () => api('bot', { id: b.id, op: 'delete' }),
                    'Delete',
                  )
                }
              >
                Delete
              </button>
            </div>
            <small>
              {b.paused ? 'Paused' : b.visibility === 'draft' ? 'Draft' : 'Active'} · {b.uses || 0} runs ·{' '}
              {b.errors?.length || 0} errors
            </small>
            {b.visibility === 'unlisted' && (
              <button
                className="textLink"
                onClick={() => navigator.clipboard.writeText(url).then(() => a.toast('Link copied'))}
              >
                Copy unlisted bot link
              </button>
            )}
          </>
        )}
        {b.visibility !== 'draft' && (
          <>
            <h3>Add to server</h3>
            {!servers.length && (
              <button className="secondary" onClick={() => a.open('addServer')}>
                Create a server
              </button>
            )}
            {servers.map((s) => (
              <div className="row" key={s.id}>
                <Avatar src={s.icon} square />
                <b className="grow ellipsis">{s.name}</b>
                <button
                  className="primary small"
                  onClick={() =>
                    a.act(
                      'bot',
                      { id: b.id, op: 'install', server: s.id, token: a.modal.item?.token || b.token },
                      () => {
                        a.close()
                        a.toast('Installed on ' + s.name)
                      },
                    )
                  }
                >
                  {s.bots[b.id] ? 'Reapprove' : 'Install'}
                </button>
                {s.bots[b.id] && (
                  <Icon
                    icon={X}
                    label="Uninstall bot"
                    onClick={() => a.act('bot', { id: b.id, op: 'uninstall', server: s.id })}
                  />
                )}
              </div>
            ))}
          </>
        )}
        {b.visibility === 'public' && <Review target={b} />}
        {!mine && !b.builtin && (
          <button className="dangerText" onClick={() => a.open('report', { id: b.id })}>
            Report bot
          </button>
        )}
      </div>
    </Modal>
  )
}
const hints = {
  say: 'Hello, {user}!',
  random: 'Choice 1|Choice 2',
  game: 'Game name or {args}',
  poll: 'Question|First|Second',
  picture: 'HTTPS image URL',
  giveaway: 'Prize',
  xp: 'XP amount',
  coins: 'Coin amount',
  dm: 'Private notification',
  button: 'Button label',
  audio: 'sunrise, orbit or chill',
  role: 'Role name',
  removeRole: 'Role name',
  timeout: 'Duration in seconds',
  kick: 'Moderator command',
  ban: 'Moderator command',
  ai: '{args}',
}
export function Editor() {
  const a = useApp(),
    id = a.where.id,
    old = a.bots.find((x) => x.id === (id || a.where.copy))
  const draftKey = 'bot:' + (id || (a.where.copy ? 'copy:' + a.where.copy : 'new'))
  const [b, set] = useState(
    () =>
      a.drafts.get(draftKey) ||
      (old
        ? { ...old, id, name: old.name + (id ? '' : ' copy'), visibility: id ? old.visibility : 'draft' }
        : {
            name: '',
            template: 'Blank',
            avatar: 'a14',
            category: 'Utilities',
            visibility: 'private',
            color: '#a991ff',
            rules: templates.Blank,
          }),
  )
  const patch = (v) => {
    const next = { ...b, ...v }
    a.drafts.set(draftKey, next)
    set(next)
  }
  const i = b.rules[a.where.rule] ? a.where.rule : 0,
    select = (rule, mode) => a.select({ rule }, mode),
    [out, show] = useState(null),
    [input, write] = useState(''),
    [busy, lock] = useState(false)
  const r = b.rules[i]
  function modify(v) {
    patch({ rules: b.rules.map((x, j) => (j === i ? { ...x, ...v } : x)) })
  }
  const action = (n, v) => modify({ actions: r.actions.map((x, j) => (j === n ? { ...x, ...v } : x)) })
  function move(from, to) {
    if (from === to || from < 0 || to < 0 || from >= r.actions.length || to >= r.actions.length) return
    const list = [...r.actions]
    list.splice(to, 0, list.splice(from, 1)[0])
    modify({ actions: list })
  }
  const test = async () => {
    try {
      const res = await api('try', {
        rules: [r],
        event: r.when,
        text: input || (r.when === 'command' ? '/' : '') + r.command,
      })
      show(res)
    } catch (e) {
      a.toast(e.message)
    }
  }
  const save = async (visibility) => {
    if (busy) return
    if (!b.name.trim()) return a.toast('Give your bot a name.')
    lock(true)
    try {
      await api('bot', { ...b, reviews: undefined, op: 'save', visibility })
      await a.refresh()
      a.drafts.delete(draftKey)
      a.go('bots', { tab: 'My bots' }, true)
      a.toast('Bot saved')
    } catch (e) {
      a.toast(e.message)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <PageTop title={id ? 'Edit bot' : 'Create bot'}>
        <Icon icon={ArrowLeft} label="Back to bots" onClick={() => a.go('bots', { tab: 'My bots' })} />
      </PageTop>
      <div className="scroll">
        <div className="inner stack">
          <Quota />
          <div className="editor">
            <div className="stack card">
              <div className="row">
                <Avatar src={b.avatar} size={48} square />
                <h3>Appearance</h3>
              </div>
              <Field
                label="Bot name"
                value={b.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder="Your bot name"
                maxLength={36}
              />
              <ArtPick value={b.avatar} change={(avatar) => patch({ avatar })} />
              <details open={!!a.where.appearance}>
                <summary
                  onClick={(e) => {
                    e.preventDefault()
                    a.select({ appearance: !a.where.appearance })
                  }}
                >
                  Banner, status and colour
                </summary>
                <ArtPick world value={b.banner} change={(banner) => patch({ banner })} />
                <input
                  placeholder="Custom status"
                  value={b.note || ''}
                  onChange={(e) => patch({ note: e.target.value })}
                />
                <input
                  type="color"
                  value={b.color || '#a991ff'}
                  onChange={(e) => patch({ color: e.target.value })}
                />
              </details>
              <Field label="Description">
                <textarea value={b.desc || ''} onChange={(e) => patch({ desc: e.target.value })} />
              </Field>
              <Field label="Category">
                <select value={b.category} onChange={(e) => patch({ category: e.target.value })}>
                  {options(botTypes)}
                </select>
              </Field>
              <Field label="Visibility">
                <select value={b.visibility} onChange={(e) => patch({ visibility: e.target.value })}>
                  {options(['draft', 'private', 'unlisted', 'public'])}
                </select>
              </Field>
              <small>Saving a new bot or draft uses one creation. Editing it is free.</small>
              <button disabled={busy} className="primary" onClick={() => save(b.visibility)}>
                {b.visibility === 'public'
                  ? 'Publish bot'
                  : b.visibility === 'draft'
                    ? 'Save draft'
                    : 'Save bot'}
              </button>
              {b.visibility !== 'draft' && (
                <button className="secondary" onClick={() => save('draft')}>
                  Save as draft
                </button>
              )}
            </div>
            <div className="stack">
              <div className="card stack">
                <h3>Behaviour editor</h3>
                <Field label="Start with a template">
                  <select
                    value={b.template}
                    onChange={(e) => {
                      const template = e.target.value
                      patch({ template, rules: templates[template] })
                      select(0, 'replace')
                      show(null)
                    }}
                  >
                    {options(Object.keys(templates))}
                  </select>
                </Field>
                <div className="row wrap">
                  {b.rules.map((x, j) => (
                    <button
                      key={j}
                      className={j === i ? 'primary small' : 'secondary small'}
                      onClick={() => {
                        select(j)
                        show(null)
                      }}
                    >
                      {x.when === 'command' ? '/' + x.command : title(x.when)}
                    </button>
                  ))}
                  <Icon
                    icon={Plus}
                    label="Add behaviour"
                    onClick={() => {
                      patch({ rules: [...b.rules, rule()] })
                      select(b.rules.length, 'replace')
                      show(null)
                    }}
                  />
                  {b.rules.length > 1 && (
                    <Icon
                      icon={Trash2}
                      label="Remove behaviour"
                      onClick={() => {
                        patch({ rules: b.rules.filter((_, j) => j !== i) })
                        select(0, 'replace')
                      }}
                    />
                  )}
                </div>
                <div className="block when">
                  <b>WHEN</b>
                  <select value={r.when} onChange={(e) => modify({ when: e.target.value })}>
                    {options(triggers)}
                  </select>
                  {['command', 'timer', 'button'].includes(r.when) && (
                    <input
                      aria-label="Trigger value"
                      value={r.command}
                      onChange={(e) => modify({ command: e.target.value })}
                      placeholder={r.when === 'timer' ? 'Minutes, min 5' : 'Trigger name'}
                    />
                  )}
                </div>
                <div className="block condition">
                  <b>IF</b>
                  <select value={r.if} onChange={(e) => modify({ if: e.target.value })}>
                    {options(conditions)}
                  </select>
                  {r.if !== 'always' && (
                    <input
                      aria-label="Condition"
                      placeholder="Match value"
                      value={r.match}
                      onChange={(e) => modify({ match: e.target.value })}
                    />
                  )}
                </div>
                {r.actions.map((x, j) => (
                  <div
                    className="block do"
                    key={j}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', String(j))}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      move(Number(e.dataTransfer.getData('text/plain')), j)
                    }}
                  >
                    <GripVertical size={16} />
                    <b>{j ? 'AND' : 'DO'}</b>
                    <select value={x.type} onChange={(e) => action(j, { type: e.target.value, value: '' })}>
                      {options(actions)}
                    </select>
                    <Icon size={15} icon={ArrowUp} label="Move up" onClick={() => move(j, j - 1)} />
                    <Icon size={15} icon={ArrowDown} label="Move down" onClick={() => move(j, j + 1)} />
                    {r.actions.length > 1 && (
                      <Icon
                        icon={Trash2}
                        label="Remove action"
                        size={15}
                        onClick={() => modify({ actions: r.actions.filter((_, n) => n !== j) })}
                      />
                    )}
                    <input
                      aria-label="Action value"
                      placeholder={hints[x.type]}
                      value={x.value}
                      onChange={(e) => action(j, { value: e.target.value })}
                    />
                  </div>
                ))}
                <button
                  className="secondary"
                  onClick={() => modify({ actions: [...r.actions, { type: 'say', value: '' }] })}
                >
                  <Plus size={16} />
                  Add action
                </button>
                <small>
                  Drag actions to reorder. Personalise replies with{' '}
                  {'{user}, {server}, {channel}, {game} and {args}'}.
                </small>
                <Field
                  label="Cooldown in seconds"
                  type="number"
                  min="1"
                  max="86400"
                  value={r.cooldown}
                  onChange={(e) => modify({ cooldown: e.target.value })}
                />
              </div>
              <div className="stack card">
                <h3>Practice chat</h3>
                <div className="row">
                  <input
                    placeholder={r.when === 'command' ? '/' + r.command : 'Test message'}
                    value={input}
                    onChange={(e) => write(e.target.value)}
                  />
                  <button className="secondary" onClick={test}>
                    <Play size={15} />
                    Test
                  </button>
                </div>
                {out && (
                  <div className="hint">
                    {out.messages.map((x, i) => (
                      <p key={i}>{x.text}</p>
                    ))}
                    <small>
                      Practice only · {out.points.xp} XP · {out.points.coins} coins
                    </small>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
