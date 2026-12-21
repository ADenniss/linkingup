import { useState } from 'react'
import { Plus, Compass, Copy } from 'lucide-react'
import {
  useApp,
  api,
  upload,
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
  ArtPick,
  Tabs,
  useRemote,
  permit,
  options,
  words,
} from './ui.jsx'
import { PageTop } from './accounts.jsx'
import { categories, channelTypes, permissions } from '../shared.js'
export function Communities() {
  const a = useApp(),
    [list] = useRemote('discover', {}, a.revision),
    q = a.where.q || '',
    set = (q) => a.select({ q }, 'memory'),
    sort = a.where.tab || 'Popular',
    by = (tab) => a.select({ tab }),
    cat = a.where.category || '',
    category = (category) => a.select({ category })
  const items = (list || [])
    .filter((s) => words(s.name + s.desc, q) && (!cat || s.category === cat))
    .sort((a, b) =>
      sort === 'Newest'
        ? b.created - a.created
        : sort === 'Featured'
          ? b.online - a.online
          : b.count - a.count,
    )
  return (
    <>
      <PageTop title="Discover servers">
        <button className="primary small" onClick={() => a.open('addServer')}>
          <Plus size={16} /> Add server
        </button>
      </PageTop>
      <div className="scroll">
        <div className="inner stack">
          <h1>Find your community</h1>
          <div className="row wrap">
            <SearchBox value={q} onChange={set} placeholder="Search public servers" />
            <select className="auto" value={cat} onChange={(e) => category(e.target.value)}>
              <option value="">All categories</option>
              {options(categories)}
            </select>
          </div>
          <Tabs tabs={['Popular', 'Newest', 'Featured']} active={sort} change={by} />
          <div className="cards">
            {items.map((s) => (
              <button
                className="card community"
                key={s.id}
                onClick={() => a.open('previewServer', { item: s })}
              >
                <Art className="banner" id={s.banner || s.icon} />
                <Avatar src={s.icon} size={54} square />
                <h3>{s.name}</h3>
                <p>{s.desc}</p>
                <small>
                  {s.category} · {s.count} members · {s.online} online
                </small>
              </button>
            ))}
          </div>
          {!items.length && (
            <Empty icon={Compass} title={q || cat ? 'No matching servers' : 'No public servers yet'}>
              <button className="secondary" onClick={() => a.open('addServer')}>
                Start a community
              </button>
            </Empty>
          )}
        </div>
      </div>
    </>
  )
}
function EditServer({ s }) {
  const a = useApp(),
    [icon, change] = useState(s?.icon || 'w1'),
    [banner, cover] = useState(s?.banner || 'w0'),
    [pub, set] = useState(s?.public || false)
  return (
    <Form
      save={s ? 'Save changes' : 'Create server'}
      onSubmit={async (values) => {
        const v = await api('server', {
          op: s ? 'edit' : 'create',
          id: s?.id,
          ...values,
          icon,
          banner,
          public: pub,
        })
        await a.refresh()
        if (v.room) a.chat(v.room)
        else a.close()
      }}
    >
      <Field label="Server name" name="name" defaultValue={s?.name} required maxLength={50} />
      <small>Server icon</small>
      <ArtPick value={icon} change={change} world />
      <small>Banner</small>
      <ArtPick value={banner} change={cover} world />
      <Field label="Category">
        <select name="category" defaultValue={s?.category}>
          {options(categories)}
        </select>
      </Field>
      <Field label="Description">
        <textarea name="desc" defaultValue={s?.desc} />
      </Field>
      <Field label="Rules">
        <textarea name="rules" defaultValue={s?.rules} />
      </Field>
      {a.me.guest ? (
        <small>Preview servers are private. Sign up to invite real people.</small>
      ) : (
        <CheckRow label="Public in Discover" value={pub} change={set} />
      )}
    </Form>
  )
}
function SettingsPanel({ s }) {
  const a = useApp(),
    me = a.me,
    set = (tab) => a.changeModal({ tab }),
    owner = s.owner === me.id,
    manage = permit(s, me),
    mod = permit(s, me, 'moderate')
  const [perms, change] = useState([]),
    [sticker, choose] = useState(false)
  const run = (op, b = {}, done) => a.act('server', { id: s.id, op, ...b }, done)
  const tabs = [
    'Overview',
    'Members',
    ...(manage ? ['Edit', 'Invite', 'Emoji'] : []),
    ...(owner ? ['Roles'] : []),
    ...(permit(s, me, 'bots') ? ['Bots'] : []),
    ...(mod ? ['Moderation log'] : []),
  ]
  const tab = tabs.includes(a.modal.tab) ? a.modal.tab : 'Overview'
  const link = location.origin + '/#invite/' + s.invite
  return (
    <div className="stack">
      <Tabs tabs={tabs} active={tab} change={set} />
      {tab === 'Overview' && (
        <>
          <Art className="banner" id={s.banner || s.icon} />
          <h2>{s.name}</h2>
          <small>
            {s.public ? 'Public' : 'Private'} · {s.users.length} members · {s.category}
          </small>
          <p>{s.desc}</p>
          {s.rules && (
            <>
              <h3>Rules</h3>
              <p>{s.rules}</p>
            </>
          )}
          <CheckRow
            label="Mute server notifications"
            value={me.muted.includes(s.id)}
            change={() => a.act('mute', { id: s.id })}
          />
          <button
            className="dangerText"
            onClick={() =>
              a.confirm(
                owner ? 'Delete this server?' : 'Leave server?',
                owner
                  ? 'All channels and messages will be deleted.'
                  : 'You will need to rejoin to see these chats.',
                async () => {
                  await api('server', { op: owner ? 'delete' : 'leave', id: s.id })
                  await a.refresh()
                  a.go('friends')
                },
                owner ? 'Delete' : 'Leave',
              )
            }
          >
            {owner ? 'Delete server' : 'Leave server'}
          </button>
        </>
      )}
      {tab === 'Edit' && <EditServer s={s} />}
      {tab === 'Invite' &&
        (me.guest ? (
          <button className="primary" onClick={() => a.auth()}>
            Sign up to invite people
          </button>
        ) : (
          <>
            <div className="row">
              <input readOnly value={link} />
              <Icon
                icon={Copy}
                label="Copy invite link"
                onClick={() => navigator.clipboard.writeText(link).then(() => a.toast('Link copied'))}
              />
            </div>
            <button className="textLink" onClick={() => run('rotate')}>
              Replace invite link
            </button>
            {me.friends
              .filter((x) => !s.users.includes(x))
              .map((id) => (
                <PersonRow u={a.peers[id]} key={id}>
                  <button
                    className="secondary"
                    onClick={() => run('invite', { user: id }, () => a.toast('Invite sent'))}
                  >
                    Invite
                  </button>
                </PersonRow>
              ))}
          </>
        ))}
      {tab === 'Members' &&
        s.users.map((id) => (
          <PersonRow key={id} u={a.peers[id]} desc={id === s.owner ? 'Owner' : s.assign[id] || 'Member'}>
            {mod && s.owner !== id && id !== me.id && (
              <button className="secondary" onClick={() => a.open('moderate', { id })}>
                Manage
              </button>
            )}
          </PersonRow>
        ))}
      {tab === 'Roles' && (
        <>
          <div className="row wrap">
            {Object.entries(s.roles).map(([name, v]) => (
              <span className="tag" key={name} style={{ color: v.color }}>
                {name}
              </span>
            ))}
          </div>
          <Form
            save="Save role"
            onSubmit={async (b) => {
              await api('server', { id: s.id, op: 'role', ...b, permissions: perms })
              a.toast('Role saved')
            }}
          >
            <Field name="name" label="Custom role name" required />
            <Field label="Role colour" name="color" type="color" defaultValue="#84abff" />
            {permissions.map((p) => (
              <CheckRow
                key={p}
                value={perms.includes(p)}
                label={
                  {
                    manage: 'Manage server and private channels',
                    moderate: 'Moderate members and messages',
                    post: 'Post announcements and pin',
                    bots: 'Manage bots',
                    channels: 'Manage channels',
                  }[p]
                }
                change={(on) => change(on ? [...perms, p] : perms.filter((v) => v !== p))}
              />
            ))}
          </Form>
        </>
      )}
      {tab === 'Emoji' && (
        <>
          <div className="artpick">
            {s.emoji.map((x) => (
              <Avatar key={x.src} src={x.src} />
            ))}
          </div>
          <Form
            save="Upload"
            onSubmit={async (b) => {
              const file = await upload(b.image)
              await api('server', { id: s.id, op: 'emoji', src: file.id, name: b.name, sticker })
              a.toast('Added to the sticker picker')
            }}
          >
            <Field label="Name" name="name" required />
            <Field label="Image or GIF" name="image" type="file" accept="image/*" required />
            <CheckRow label="Use as sticker" value={sticker} change={choose} />
          </Form>
        </>
      )}
      {tab === 'Bots' && (
        <>
          {Object.entries(s.bots).map(([id, b]) => (
            <div className="row spread" key={id}>
              <button onClick={() => a.open('bot', { id })}>{b.name}</button>
              <button
                className="dangerText"
                onClick={() => a.act('bot', { op: 'uninstall', server: s.id, id })}
              >
                Remove
              </button>
            </div>
          ))}
          <button className="secondary" onClick={() => a.go('bots')}>
            Browse Bot Store
          </button>
        </>
      )}
      {tab === 'Moderation log' && (
        <>
          {s.banned.map((id) => (
            <button key={id} className="secondary" onClick={() => run('unban', { user: id })}>
              Unban {id}
            </button>
          ))}
          {s.log.map((l, i) => (
            <p key={i}>
              {l.text}
              <small>{new Date(l.at).toLocaleString()}</small>
            </p>
          ))}
        </>
      )}
    </div>
  )
}
export function ServerModal() {
  const a = useApp(),
    m = a.modal,
    s = a.server,
    tab = a.modal.tab || 'Create',
    set = (tab) => a.changeModal({ tab }),
    [kind, choose] = useState('text')
  if (m.type === 'addServer')
    return (
      <Modal title="Add a server">
        <div className="stack">
          <Tabs tabs={['Create', 'Join']} active={tab} change={set} />
          {tab === 'Create' ? (
            <EditServer />
          ) : a.me.guest ? (
            <button className="primary" onClick={() => a.auth()}>
              Sign up to join
            </button>
          ) : (
            <Form
              save="Join server"
              onSubmit={async (b) => {
                const v = await api('server', { op: 'join', invite: b.invite.split('/').pop() })
                await a.refresh()
                a.chat(v.room)
              }}
            >
              <Field name="invite" label="Invite link or code" required />
            </Form>
          )}
        </div>
      </Modal>
    )
  if (m.type === 'previewServer') {
    const item = m.item
    return (
      <Modal title={item.name}>
        <div className="stack">
          <Art className="banner" id={item.banner || item.icon} />
          <p>{item.desc}</p>
          <h3>Rules</h3>
          <p>{item.rules || 'Respect other members.'}</p>
          <button
            className="primary"
            onClick={() =>
              a.me.guest ? a.auth() : a.act('server', { op: 'join', id: item.id }, (v) => a.chat(v.room))
            }
          >
            {a.servers.some((s) => s.id === item.id) ? 'Open server' : 'Join server'}
          </button>
        </div>
      </Modal>
    )
  }
  if (!s) return null
  if (m.type === 'serverSettings')
    return (
      <Modal title="Server details">
        <SettingsPanel s={s} />
      </Modal>
    )
  if (m.type === 'channel')
    return (
      <Modal title="New channel">
        <Form
          save="Create channel"
          onSubmit={async (b) => {
            const v = await api('server', { id: s.id, op: 'channel', kind, ...b })
            await a.refresh()
            a.chat(v.room)
          }}
        >
          <Field label="Name" name="name" required />
          <Field label="Category" name="category" defaultValue={m.category || 'Text channels'} required />
          <Field label="Type">
            <select value={kind} onChange={(e) => choose(e.target.value)}>
              {options(channelTypes)}
            </select>
          </Field>
          <Field label="Who can view">
            <select name="restrict">
              {kind !== 'private' && <option value="">Everyone</option>}
              {options(Object.keys(s.roles))}
            </select>
          </Field>
        </Form>
      </Modal>
    )
  const id = m.id,
    run = (op, b) => a.act('server', { id: s.id, op, user: id, ...b }, a.close)
  return (
    <Modal title="Manage member">
      <div className="stack">
        <PersonRow u={a.peers[id]} />
        {s.owner === a.me.id && (
          <Field label="Role">
            <select
              value={s.assign[id] || 'Member'}
              onChange={(e) => run('assign', { role: e.target.value })}
            >
              {options(Object.keys(s.roles))}
            </select>
          </Field>
        )}
        <button className="secondary" onClick={() => run('warn')}>
          Warn
        </button>
        <button
          className="secondary"
          onClick={() => run('timeout', { seconds: s.timeouts[id] > Date.now() ? 0 : 600 })}
        >
          {s.timeouts[id] > Date.now() ? 'Remove timeout' : 'Mute for 10 minutes'}
        </button>
        {['kick', 'ban'].map((op) => (
          <button
            className="dangerText"
            key={op}
            onClick={() =>
              a.confirm(
                'Remove member?',
                op === 'ban'
                  ? 'This also blocks them from returning.'
                  : 'They can rejoin with an invitation.',
                () => run(op),
                op,
              )
            }
          >
            {op === 'ban' ? 'Ban' : 'Kick'}
          </button>
        ))}
      </div>
    </Modal>
  )
}
