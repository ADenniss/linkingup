import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import {
  Users,
  UserPlus,
  MessageCircle,
  Phone,
  Video,
  Search,
  Menu,
  PanelRight,
  Pin,
  Ellipsis,
  Plus,
  SmilePlus,
  Reply,
  Smile,
  Mic,
  Send,
  ChevronRight,
  Gamepad2,
  File,
  Download,
  Copy,
  Forward,
  Trash2,
  Pencil,
  Flag,
  X,
  CheckCheck,
  Square,
  Hash,
  Volume2,
  Crown,
  Paperclip,
  Settings,
  Sticker,
  BellOff,
  LogOut,
} from 'lucide-react'
import {
  useApp,
  request,
  api,
  upload,
  Icon,
  Avatar,
  SearchBox,
  Section,
  Modal,
  Field,
  Empty,
  Art,
  roomName,
  other,
  permit,
  statusText,
  isActive,
  GameArt,
  tzTime,
  fileUrl,
  Tabs,
} from './ui.jsx'
import { Song } from './calls.jsx'

const emojis =
  '🔥 💜 😂 ❤️ 🥹 🙌 👍 😍 👀 👋 🎉 💯 😎 🤣 😭 🤯 🫡 💀 ✨ 🚀 🎮 🤔 ❤️‍🔥 ☕ 😅 😊 😮 🤝 🎵 🥳 🌸 🫶 💫 👏 🥲 🤩 😊 😉 😆 🤗 😜 😢 😡 😱 😴 🙏 👎 ⭐'.split(
    ' ',
  )
const colour = (u) =>
  u?.color || ['#a998ff', '#ff989e', '#68d5ca', '#ffbf76', '#90beff'][(u?.id?.charCodeAt(3) || 0) % 5]
function TextBody({ text }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+|\*\*[^*\n]+\*\*|_[^_\n]+_|\x60[^\x60\n]+\x60|@\w+)/g).map((x, i) => {
        if (i % 2 === 0) return x
        if (/^https?:/.test(x))
          return (
            <a key={i} href={x} target="_blank" rel="noreferrer">
              {x}
            </a>
          )
        if (x.startsWith('@')) return <mark key={i}>{x}</mark>
        if (x[0] === '*') return <strong key={i}>{x.slice(2, -2)}</strong>
        if (x[0] === '_') return <i key={i}>{x.slice(1, -1)}</i>
        return <code key={i}>{x.slice(1, -1)}</code>
      })}
    </>
  )
}
function Media({ m, thumb = false }) {
  const a = useApp(),
    f = m.file,
    src = f ? fileUrl(f.id) : null
  if (m.art || f?.type.startsWith('image/'))
    return (
      <button
        className={'photo ' + (thumb ? 'thumb ' : m.sticker ? 'sticker ' : m.art === 'realm' ? 'realm ' : '')}
        aria-label="Open shared image"
        onClick={() => a.open('image', { item: m })}
      >
        {m.art ? <Art id={m.art} /> : <img src={src} loading="lazy" alt={f.name} />}
      </button>
    )
  if (!f) return null
  if (f.type.startsWith('video')) return <video src={src} controls playsInline />
  if (f.type.startsWith('audio')) return <audio src={src} controls />
  return (
    <a href={src} className="download" download={f.name}>
      <File size={21} />
      {f.name}
      <Download size={17} />
    </a>
  )
}
function Tournament({ m }) {
  const a = useApp(),
    c = m.contest,
    entries = Object.entries(c.players).sort((a, b) => (b[1] ?? -1) - (a[1] ?? -1))
  const update = (fields) => a.act('message', { op: 'contest', id: m.id, ...fields })
  return (
    <div className="tournament stack">
      <b>{c.closed ? 'Final results' : 'Friendly tournament'}</b>
      <small>Self-reported best scores</small>
      {entries.map(([id, score], i) => (
        <div className="row spread" key={id}>
          <span>
            {i === 0 && score != null ? '🏆 ' : ''}
            {a.peers[id]?.name || 'Former player'}
          </span>
          <b>{score ?? 'Joined'}</b>
        </div>
      ))}
      {!c.closed && (
        <div className="row wrap">
          {Object.hasOwn(c.players, a.me.id) ? (
            <button
              className="secondary small"
              onClick={() => {
                const score = prompt('Your best score')
                if (score?.trim()) update({ score: Number(score) })
              }}
            >
              Submit score
            </button>
          ) : (
            <button className="primary small" onClick={() => update({})}>
              Join tournament
            </button>
          )}
          {a.me.id === m.from && (
            <button
              className="textLink"
              onClick={() =>
                a.confirm(
                  'Finish tournament?',
                  'New scores will no longer be accepted.',
                  () => update({ close: true }),
                  'Finish',
                )
              }
            >
              Finish
            </button>
          )}
        </div>
      )}
    </div>
  )
}
function Message({ m, all, compact = false }) {
  const a = useApp(),
    u = m.bot || a.peers[m.from],
    mine = m.from === a.me.id,
    replyTo = all.find((x) => x.id === m.reply),
    r = a.room
  const more = () => a.open('message', { item: m })
  const react = (emoji) => a.act('message', { op: 'react', id: m.id, emoji })
  const game = a.games.find((g) => g.id === m.game)
  function profile() {
    if (m.bot) a.open('bot', { id: m.bot.id })
    else if (u) a.open('profile', { id: u.id })
  }
  return (
    <article
      id={'msg' + m.id}
      className={
        'message ' +
        (!compact && a.where.jump === m.id ? 'jumpTarget ' : '') +
        (m.pin ? 'pinned ' : '') +
        (compact ? 'compact ' : '')
      }
    >
      {replyTo && (
        <button className="replyPreview" onClick={() => a.chat(m.room, m.reply)}>
          <Reply size={14} />
          <b>{a.peers[replyTo.from]?.name}</b>
          <span className="ellipsis">{replyTo.text || 'Attachment'}</span>
        </button>
      )}
      <Avatar user={u} status={false} onClick={profile} size={40} />
      <div className="bubble">
        <div className="byline">
          <button onClick={profile} style={{ color: colour(u) }}>
            {u?.name || 'Former member'}
          </button>
          {m.bot && <span className="tag">Bot</span>}
          {a.server?.points[m.from]?.badge}
          <time title={new Date(m.at).toLocaleString()}>{tzTime(m.at, a.me.prefs.language)}</time>
          {m.pin && <Pin size={13} />} {m.forwarded && <small>Forwarded</small>}
          {m.edited && <small>Edited</small>}
          {mine && !r?.server && r?.read >= m.at && (
            <CheckCheck className="read" size={15} aria-label="Read" />
          )}
        </div>
        {m.text && (
          <div className="messageText" onDoubleClick={() => !compact && react('💜')}>
            <TextBody text={m.text} />
          </div>
        )}
        <Media m={m} />
        {m.audio && <Song name={m.audio} />}
        {game && (
          <button className="gameLink" onClick={() => a.open('game', { id: game.id })}>
            <GameArt game={game} />
            <div className="grow">
              <b>{game.title}</b>
              <small>Open in Game Hub</small>
            </div>
            <Gamepad2 />
          </button>
        )}
        {m.contest && <Tournament m={m} />}
        {m.invite && (
          <button
            className="secondary"
            onClick={() => a.act('server', { op: 'join', invite: m.invite }, (x) => a.chat(x.room))}
          >
            Join server
          </button>
        )}
        {m.hub && (
          <button className="secondary" onClick={() => a.go('games')}>
            Game Hub
          </button>
        )}
        {m.poll &&
          m.poll.options.map((opt, i) => (
            <button
              className={'poll ' + (m.poll.votes[a.me.id] === i ? 'choice' : '')}
              key={i}
              onClick={() => a.act('message', { id: m.id, op: 'vote', vote: i })}
            >
              {opt}
              <b>{Object.values(m.poll.votes).filter((v) => v === i).length}</b>
            </button>
          ))}
        {m.button && (
          <button className="secondary" onClick={() => a.act('message', { id: m.id, op: 'button' })}>
            {m.button}
          </button>
        )}
        {!!Object.keys(m.reactions).length && (
          <div className="reactions">
            {Object.entries(m.reactions).map(([emoji, ids]) => (
              <button
                key={emoji}
                title={ids.map((id) => a.peers[id]?.name).join(', ')}
                className={ids.includes(a.me.id) ? 'reacted' : ''}
                onClick={() => react(emoji)}
              >
                {emoji}
                <span>{ids.length}</span>
              </button>
            ))}
            <Icon
              icon={SmilePlus}
              label="Add reaction"
              size={16}
              onClick={() => a.open('react', { item: m })}
            />
          </div>
        )}
      </div>
      {!compact && (
        <div className="messageTools">
          <Icon icon={SmilePlus} label="React" size={17} onClick={() => a.open('react', { item: m })} />
          <Icon icon={Reply} label="Reply" size={17} onClick={() => a.compose('reply', m)} />
          <Icon icon={Ellipsis} label="Message options" size={18} onClick={more} />
        </div>
      )}
    </article>
  )
}
function Details({ members, list, hide }) {
  const a = useApp(),
    s = a.server,
    r = a.room,
    dm = r.kind === 'dm',
    v = other(r, a)
  const media = list.filter((m) => !m.sticker && (m.art || m.file?.type.startsWith('image/'))).reverse()
  const collapsed = a.where.collapsed
  return (
    <aside className="details">
      <Icon className="closeDetails" icon={X} label="Close details" onClick={hide} />
      {dm ? (
        <div className="dmprofile">
          <Art className="banner" id={v?.banner || 'w0'} />
          <Avatar user={v} size={80} />
          <h2>{v?.name}</h2>
          <small>@{v?.handle}</small>
          <p>{v?.bio}</p>
          <button className="secondary" onClick={() => a.open('profile', { id: v?.id })}>
            View profile
          </button>
        </div>
      ) : (
        <>
          <Section
            label={
              <button onClick={() => a.select({ collapsed: !collapsed })}>
                Members <span>{members.length}</span>
              </button>
            }
          >
            {(s ? permit(s, a.me) : r.owner === a.me.id) && (
              <Icon
                icon={UserPlus}
                label="Add members"
                size={18}
                onClick={() =>
                  s ? a.open('serverSettings', { tab: 'Invite' }) : a.open('newChat', { group: r })
                }
              />
            )}
          </Section>
          {!collapsed && (
            <div className="memberList">
              {members.map((v) => {
                const g = a.games.find((g) => g.id === v.game)
                return (
                  <button key={v.id} className="member row" onClick={() => a.open('profile', { id: v.id })}>
                    <Avatar user={v} size={37} />
                    <div className="grow">
                      <b>
                        {v.name}
                        {(s?.owner || r.owner) === v.id && (
                          <Crown size={14} className="crown" fill="currentColor" />
                        )}
                        {v.id === a.me.id && <span className="you">you</span>}
                      </b>
                      <small>
                        {g ? (
                          <>
                            <Gamepad2 size={14} />
                            {g.title}
                          </>
                        ) : (
                          s?.assign[v.id] || v.note || statusText(v.status)
                        )}
                      </small>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
      <div className="detailGroup">
        <Section label="Shared media">
          <button className="textLink" onClick={() => a.open('media')}>
            View all
          </button>
        </Section>
        {media.length ? (
          <div className="mediaGrid">
            {media.slice(0, 6).map((m) => (
              <Media key={m.id} m={m} thumb />
            ))}
          </div>
        ) : (
          <small>No images shared yet</small>
        )}
      </div>
      <div className="detailGroup">
        {[
          ['pins', 'Pinned messages', Pin],
          ['files', 'Shared files', File],
          ['links', 'Shared links', Paperclip],
        ].map(([type, label, I]) => (
          <button key={type} className="detailLink" onClick={() => a.open(type)}>
            <I size={17} />
            {label}
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </aside>
  )
}
function Composer({ edit, reply }) {
  const a = useApp(),
    r = a.room,
    draftKey = 'chat:' + r.id + (edit ? ':edit:' + edit.id : ''),
    [text, write] = useState(() => a.drafts.get(draftKey) ?? edit?.text ?? ''),
    set = (value) => {
      if (value || edit) a.drafts.set(draftKey, value)
      else a.drafts.delete(draftKey)
      write(value)
    },
    [file, attach] = useState(null),
    [busy, working] = useState(false),
    picker = a.where.picker,
    pick = (picker) => a.select({ picker }, picker ? 'push' : 'dismiss'),
    [recording, record] = useState(false)
  const ref = useRef(),
    fileRef = useRef(),
    audio = useRef(),
    last = useRef(0),
    panel = useRef()
  const focus = () => ref.current?.focus()
  useEffect(() => {
    if (edit || reply) focus()
  }, [edit?.id, reply?.id])
  useEffect(() => {
    const close = (e) => {
      if (picker && !panel.current?.contains(e.target)) a.select({ picker: '' }, 'replace')
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [picker])
  useEffect(() => () => audio.current?.stream.getTracks().forEach((t) => t.stop()), [])
  const send = async (extra = {}) => {
    if (busy || (!text.trim() && !file && !extra.art)) return
    working(true)
    try {
      if (edit) await api('message', { id: edit.id, op: 'edit', text })
      else await api('send', { room: r.id, text, file: file?.id, reply: reply?.id, ...extra })
      a.drafts.delete(draftKey)
      write('')
      attach(null)
      if (panel.current && (edit || reply || picker)) a.select({ compose: null, picker: '' }, 'dismiss')
      await a.refresh()
      requestAnimationFrame(focus)
    } catch (e) {
      a.toast(e.message)
    } finally {
      working(false)
    }
  }
  const uploadFile = async (f) => {
    if (!f) return
    working(true)
    try {
      attach(await upload(f))
    } catch (e) {
      a.toast(e.message)
    } finally {
      working(false)
      focus()
    }
  }
  const voice = async () => {
    if (recording) {
      audio.current.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }),
        rec = (audio.current = new MediaRecorder(stream)),
        chunks = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => {
        record(false)
        stream.getTracks().forEach((t) => t.stop())
        uploadFile(
          new window.File(chunks, ['Voice note.' + (rec.mimeType.includes('mp4') ? 'm4a' : 'webm')], {
            type: rec.mimeType.split(';')[0],
          }),
        )
      }
      rec.start()
      record(true)
      setTimeout(() => {
        if (rec.state === 'recording') rec.stop()
      }, 120000)
    } catch {
      a.toast('Allow microphone access to record a voice message.')
    }
  }
  const typing = a.typing[r.id]
  const toggle = (k) => pick(picker === k ? '' : k)
  const commands = Object.keys(a.server?.bots || {})
    .flatMap((id) => a.bots.find((b) => b.id === id)?.commands || [])
    .filter((c) => ('/' + c).startsWith(text))
  const mention = text.match(/@(\w*)$/)?.[1]
  const matching =
    mention != null
      ? Object.values(a.peers)
          .filter((u) => (r.users || a.server?.users).includes(u.id) && u.handle.startsWith(mention))
          .slice(0, 6)
      : []
  return (
    <div className="composerWrap" ref={panel}>
      {typing?.until > a.now && <div className="typing">{a.peers[typing.id]?.name} is typing…</div>}
      {(reply || edit || file) && (
        <div className="respond">
          <span className="ellipsis">
            {edit
              ? 'Editing your message'
              : file
                ? 'Attached · ' + file.name
                : 'Replying to ' + (a.peers[reply?.from]?.name || 'bot') + ' · ' + reply?.text}
          </span>
          <Icon
            icon={X}
            label="Cancel"
            onClick={() => {
              if (edit) a.drafts.delete(draftKey)
              attach(null)
              if (edit || reply) a.select({ compose: null }, 'dismiss')
            }}
          />
        </div>
      )}
      {picker && (
        <div className="picker">
          {picker === 'add' ? (
            <>
              <button
                onClick={() => {
                  fileRef.current.click()
                  pick('')
                }}
              >
                <Paperclip size={18} />
                Upload a file
              </button>
              <button onClick={() => a.go('games')}>
                <Gamepad2 size={18} />
                Invite to a game
              </button>
              <button onClick={() => toggle('Stickers')}>
                <Sticker size={18} />
                Send a sticker
              </button>
            </>
          ) : (
            <>
              <Tabs tabs={['Emoji', 'Stickers', 'GIFs']} active={picker} change={pick} />
              {picker === 'Emoji' ? (
                <div className="emojiGrid">
                  {emojis.map((e, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        set(text + e)
                        pick('')
                        focus()
                      }}
                    >
                      {e}
                    </button>
                  ))}
                </div>
              ) : picker === 'Stickers' ? (
                <div className="stickerGrid">
                  {[
                    ...(a.server?.emoji || []).map((v) => v.src),
                    ...['a2', 'a6', 'a9', 'a11', 'a13', 'a14', 'a8', 'a15'],
                  ].map((id, i) => (
                    <button key={i} onClick={() => send({ art: id, sticker: true })}>
                      <Art id={id} />
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <p>Share an animated GIF from your device.</p>
                  <button
                    onClick={() => {
                      fileRef.current.accept = 'image/gif'
                      fileRef.current.click()
                      pick('')
                    }}
                  >
                    Choose GIF
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {!picker && text.startsWith('/') && !!commands.length && (
        <div className="picker">
          {commands.map((c) => (
            <button
              key={c}
              onClick={() => {
                set('/' + c + ' ')
                focus()
              }}
            >
              /{c}
            </button>
          ))}
        </div>
      )}
      {!picker && !!matching.length && (
        <div className="picker">
          {matching.map((u) => (
            <button
              key={u.id}
              onClick={() => {
                set(text.replace(/@\w*$/, '@' + u.handle + ' '))
                focus()
              }}
            >
              @{u.handle}
            </button>
          ))}
        </div>
      )}
      <div
        className="composer"
        onDrop={(e) => {
          e.preventDefault()
          uploadFile(e.dataTransfer.files[0])
        }}
        onDragOver={(e) => e.preventDefault()}
      >
        <input
          type="file"
          hidden
          ref={fileRef}
          onChange={(e) => {
            uploadFile(e.target.files[0])
            e.target.value = ''
            e.target.accept = ''
          }}
        />
        <Icon icon={Plus} className="attachButton" label="Attach" size={21} onClick={() => toggle('add')} />
        <textarea
          rows={1}
          ref={ref}
          aria-label="Message"
          placeholder={
            recording
              ? 'Recording voice note…'
              : busy
                ? 'Working…'
                : 'Message ' + (r.server ? '#' : '') + roomName(r, a)
          }
          value={text}
          disabled={busy || recording}
          maxLength={4000}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault()
              uploadFile(e.clipboardData.files[0])
            }
          }}
          onChange={(e) => {
            set(e.target.value)
            if (last.current < Date.now() - 1500) {
              last.current = Date.now()
              a.signal({ type: 'typing', room: r.id })
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <Icon
          icon={recording ? Square : Mic}
          className={recording ? 'dangerText' : ''}
          label={recording ? 'Stop recording' : 'Record voice message'}
          onClick={voice}
        />
        <button className="gif" aria-label="GIFs" onClick={() => toggle('GIFs')}>
          GIF
        </button>
        <Icon icon={Smile} label="Emoji" size={22} onClick={() => toggle('Emoji')} />
        <Icon
          icon={Send}
          className="send"
          label="Send message"
          size={19}
          onClick={() => send()}
          disabled={busy || recording}
        />
      </div>
    </div>
  )
}
export function Chat() {
  const a = useApp(),
    r = a.room,
    s = a.server,
    u = other(r, a),
    [wide, setWide] = useState(() => innerWidth >= 1110),
    details = a.where.details ?? wide,
    [list, set] = useState([]),
    { compose, jump } = a.where,
    [limit, setLimit] = useState(true),
    [archive, setArchive] = useState(false)
  const box = useRef(),
    initial = useRef(true),
    restoreTop = useRef(a.feedOffset),
    bottom = useRef(true)
  useLayoutEffect(() => {
    const el = box.current
    if (list.length && restoreTop.current != null) {
      el.scrollTop = restoreTop.current
      restoreTop.current = undefined
      bottom.current = false
    } else if (bottom.current) el.scrollTop = el.scrollHeight
  }, [list])
  useEffect(() => {
    const el = box.current
    const mq = matchMedia('(min-width:1110px)')
    const resize = (e) => {
      setWide(e.matches)
      a.select({ details: undefined }, 'replace')
    }
    const observer = new ResizeObserver(() => {
      if (bottom.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    mq.addEventListener('change', resize)
    return () => {
      mq.removeEventListener('change', resize)
      observer.disconnect()
    }
  }, [])
  const ids = s ? s.users : r.users
  const members = ids.map((id) => a.peers[id]).filter(Boolean)
  const live = members.filter((v) => isActive(v.status)).length
  const name = roomName(r, a)
  const covered = !!(
    a.modal ||
    a.drawer ||
    a.call.ring ||
    (a.call.room && !a.call.min) ||
    (a.player && !a.mini)
  )
  const before = async () => {
    const el = box.current,
      h = el.scrollHeight
    const older = await request('/api/messages/' + r.id + '?before=' + list[0].at)
    setLimit(older.length === 80)
    set([...older, ...list])
    requestAnimationFrame(() => (el.scrollTop += el.scrollHeight - h))
  }
  useEffect(() => {
    let live = true
    const path = '/api/messages/' + r.id
    request(path)
      .then(async (batch) => {
        if (!live) return
        const older = !!jump && !batch.some((m) => m.id === jump)
        if (older) {
          const around = await request(path + '?around=' + encodeURIComponent(jump))
          if (!live) return
          if (!around.length) {
            a.toast('This message is no longer available.')
            a.select({ jump: undefined }, 'replace')
            return
          }
          batch = around
        }
        setArchive(older)
        const el = box.current
        bottom.current =
          initial.current ||
          el.scrollTop >= el.scrollHeight - el.clientHeight - 85 ||
          (batch.at(-1)?.from === a.me.id && batch.at(-1)?.id !== list.at(-1)?.id)
        set((old) => [
          ...old.filter(
            (m) => older === archive && old.length > 80 && batch.length >= 79 && m.at < batch[0].at,
          ),
          ...batch,
        ])
        if (initial.current || older !== archive) setLimit(batch.length === 80)
        initial.current = false

        const last = batch.at(-1)
        if (!older && last && r.unread && !document.hidden && !covered)
          api('seen', { room: r.id, last: last.id })
            .then(a.refresh)
            .catch(() => {})
      })
      .catch((e) => a.toast(e.message))
    return () => {
      live = false
    }
  }, [a.revision, r.id, jump, covered])
  const focused = useRef()
  useLayoutEffect(() => {
    if (!jump) {
      if (focused.current) box.current.scrollTop = box.current.scrollHeight
      focused.current = null
      return
    }
    if (focused.current === jump) return
    const target = document.getElementById('msg' + jump)
    if (target && box.current.contains(target)) {
      target.scrollIntoView({ block: 'center' })
      focused.current = jump
    }
  }, [jump, list])
  const changeDetails = () => {
    if (details !== wide) a.select({ details: undefined }, 'dismiss')
    else a.select({ details: !details })
  }
  return (
    <>
      <header className="chatHead">
        <Icon icon={Menu} label="Open navigation" className="mobileMenu" onClick={() => a.setDrawer(true)} />
        <button
          className="row grow chatName"
          onClick={() =>
            s
              ? a.open('serverSettings')
              : u && r.kind === 'dm'
                ? a.open('profile', { id: u.id })
                : changeDetails()
          }
        >
          {s ? <Hash size={24} /> : <Avatar user={r.kind === 'dm' ? u : null} src={r.icon} size={41} />}
          <div className="grow">
            <h2 className="ellipsis">{name}</h2>
            <small>
              {r.kind === 'dm' ? (
                statusText(u?.status)
              ) : (
                <>
                  {members.length} members <span>·</span> <i /> {live} online
                </>
              )}
            </small>
          </div>
        </button>
        <div className="headActions">
          <Icon
            icon={Phone}
            label="Start voice call"
            className={r.call.length ? 'onlineText' : ''}
            onClick={() => a.call.join(r.id)}
          />
          <Icon icon={Video} size={22} label="Start video call" onClick={() => a.call.join(r.id, true)} />
          <i />
          <Icon icon={Pin} className="hideSmall" label="Pinned messages" onClick={() => a.open('pins')} />
          <Icon icon={Search} label="Search conversation" onClick={() => a.open('search')} />
          <Icon
            icon={PanelRight}
            label="Toggle details"
            className={details ? 'activeIcon' : ''}
            onClick={changeDetails}
          />
          <Icon icon={Ellipsis} label="Conversation options" onClick={() => a.open('options')} />
          {a.me.guest && (
            <>
              <i className="guestBreak" />
              <button className="signIn" onClick={() => a.auth('Log in')}>
                Log in
              </button>
              <button className="primary small join" onClick={() => a.auth()}>
                Sign up
              </button>
            </>
          )}
        </div>
      </header>
      <div className="chatBody">
        <section
          className="conversation"
          style={
            a.me.prefs.background === 'Stars'
              ? {
                  backgroundImage: 'radial-gradient(var(--edge) 1px,transparent 1px)',
                  backgroundSize: '20px 20px',
                }
              : undefined
          }
        >
          {!!r.call.length && a.call.room !== r.id && (
            <button className="callNotice" onClick={() => a.call.join(r.id)}>
              <Volume2 size={18} />
              {r.call.length} in call · Join
            </button>
          )}
          <div
            className={
              'feed ' +
              (a.me.guest && r.name === 'Pixel Lounge' && list.at(-1)?.from === 'sample4'
                ? 'previewFeed'
                : '')
            }
            ref={box}
            onScroll={(e) => {
              const el = e.currentTarget
              bottom.current = el.scrollTop >= el.scrollHeight - el.clientHeight - 85
            }}
            onLoadCapture={() => {
              const el = box.current
              if (bottom.current && el) el.scrollTop = el.scrollHeight
            }}
          >
            {limit && !!list.length && (
              <button className="older" onClick={before}>
                Load earlier messages
              </button>
            )}
            {!list.length && !initial.current && (
              <Empty icon={MessageCircle} title={'Welcome to ' + name}>
                <p>Send the first message.</p>
              </Empty>
            )}
            {list
              .filter(
                (x) =>
                  !(
                    a.me.guest &&
                    r.kind === 'group' &&
                    x.from.startsWith('sample') &&
                    x.art &&
                    x.art !== 'realm' &&
                    !x.text
                  ),
              )
              .map((m, i, displayList) => {
                const day = new Date(m.at).toDateString(),
                  today = new Date().toDateString()
                return (
                  <div key={m.id}>
                    {day !== new Date(displayList[i - 1]?.at).toDateString() && (
                      <div className="day">
                        <span>
                          {day === today
                            ? 'Today'
                            : new Date(m.at).toLocaleDateString(undefined, {
                                month: 'long',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                        </span>
                      </div>
                    )}
                    <Message m={m} all={list} />
                  </div>
                )
              })}
          </div>
          {archive && (
            <button className="textLink" onClick={() => a.chat(r.id)}>
              Jump to latest messages
            </button>
          )}
          <Composer
            key={compose?.mode === 'edit' ? compose.item.id : 'new'}
            edit={compose?.mode === 'edit' && compose.item}
            reply={compose?.mode === 'reply' && compose.item}
          />
        </section>
        {details && <Details members={members} list={list} hide={changeDetails} />}
      </div>
    </>
  )
}
export function ChatModal() {
  const a = useApp(),
    m = a.modal,
    r = a.room,
    s = a.server,
    msg = m.item,
    q = m.q || '',
    setQ = (q) => a.changeModal({ q }, 'memory'),
    [results, set] = useState([]),
    [text, write] = useState(m.text || '')
  useEffect(() => {
    let live = true
    if (['pins', 'files', 'links', 'media'].includes(m.type)) {
      request('/api/messages/' + r.id + '?section=' + m.type)
        .then((list) => {
          if (live) set(list.reverse())
        })
        .catch((e) => a.toast(e.message))
      return () => {
        live = false
      }
    }
    set([])
    if (['search', 'globalSearch'].includes(m.type) && q) {
      const t = setTimeout(
        () =>
          Promise.all(
            (m.type === 'search' ? [r] : a.rooms).map((r) =>
              request('/api/messages/' + r.id + '?q=' + encodeURIComponent(q)),
            ),
          )
            .then((l) => live && set(l.flat()))
            .catch((e) => a.toast(e.message)),
        200,
      )
      return () => {
        live = false
        clearTimeout(t)
      }
    }
  }, [q, r?.id, m.type])
  if (m.type === 'image')
    return (
      <Modal title={msg.file?.name || 'Shared image'} wide className="viewer">
        {msg.art ? (
          <Art className={'zoom ' + (msg.art === 'realm' ? 'widePic' : '')} id={msg.art} />
        ) : (
          <img src={fileUrl(msg.file.id)} alt="Shared" />
        )}
      </Modal>
    )
  if (m.type === 'react')
    return (
      <Modal title="Add a reaction">
        <div className="emojiGrid">
          {emojis.map((emoji, i) => (
            <button
              key={i}
              onClick={() => {
                a.act('message', { op: 'react', emoji, id: msg.id })
                a.close()
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      </Modal>
    )
  if (m.type === 'media')
    return (
      <Modal title="Shared media">
        <div className="mediaGrid">
          {results.map((m) => (
            <Media key={m.id} m={m} thumb />
          ))}
        </div>
        {!results.length && <Empty title="No shared photos yet" />}
      </Modal>
    )
  if (['pins', 'files', 'links', 'search', 'globalSearch'].includes(m.type)) {
    const search = m.type.includes('earch'),
      items = results
    return (
      <Modal
        title={
          {
            pins: 'Pinned messages',
            files: 'Shared files',
            links: 'Shared links',
            search: 'Search conversation',
            globalSearch: 'Search messages',
          }[m.type]
        }
      >
        {search && <SearchBox value={q} onChange={setQ} autoFocus />}
        {!items.length ? (
          <Empty title={search ? 'Search your message history' : 'Nothing here yet'} />
        ) : (
          items.map((x) => (
            <div className="result" key={x.id}>
              <Message m={x} all={items} compact />
              <button className="textLink" onClick={() => a.chat(x.room, x.id)}>
                Go to conversation
              </button>
            </div>
          ))
        )}
      </Modal>
    )
  }
  if (m.type === 'share')
    return (
      <Modal title={m.game ? 'Invite to ' + m.game.title : 'Forward message'}>
        {m.game && (
          <Field label="Room code, event time or invitation">
            <textarea value={text} onChange={(e) => write(e.target.value)} />
          </Field>
        )}
        {a.rooms.map((rr) => (
          <button
            className="notice"
            key={rr.id}
            onClick={() =>
              a.act(
                'send',
                { room: rr.id, text, game: m.game?.id, forward: m.forward, tournament: m.tournament },
                () => {
                  a.close()
                  a.toast('Sent to ' + roomName(rr, a))
                },
              )
            }
          >
            <Avatar
              user={rr.server ? null : other(rr, a)}
              src={rr.icon || a.servers.find((x) => x.id === rr.server)?.icon}
            />
            {roomName(rr, a)}
            <Send size={16} />
          </button>
        ))}
        {!a.rooms.length && (
          <button className="secondary" onClick={() => a.open('newChat')}>
            Start a conversation
          </button>
        )}
      </Modal>
    )
  const action = (op) => {
    a.act('message', { op, id: msg.id })
    a.close()
  }
  if (m.type === 'message')
    return (
      <Modal title="Message options">
        <div className="menuList">
          <button onClick={() => a.open('react', { item: msg })}>
            <SmilePlus />
            React
          </button>
          <button
            onClick={() => {
              a.compose('reply', msg)
            }}
          >
            <Reply />
            Reply
          </button>
          <button
            onClick={() => {
              navigator.clipboard.writeText(msg.text)
              a.close()
              a.toast('Copied')
            }}
          >
            <Copy />
            Copy
          </button>
          <button onClick={() => a.open('share', { forward: msg.id })}>
            <Forward />
            Forward
          </button>
          {(!s || permit(s, a.me, 'post')) && (
            <button onClick={() => action('pin')}>
              <Pin />
              {msg.pin ? 'Unpin' : 'Pin'} message
            </button>
          )}
          {msg.from === a.me.id && (
            <button
              onClick={() => {
                a.compose('edit', msg)
              }}
            >
              <Pencil />
              Edit
            </button>
          )}
          <button onClick={() => a.open('report', { id: msg.id })}>
            <Flag />
            Report
          </button>
          {(msg.from === a.me.id || permit(s, a.me, 'moderate')) && (
            <button className="dangerText" onClick={() => action('delete')}>
              <Trash2 />
              Delete
            </button>
          )}
        </div>
      </Modal>
    )
  if (m.type === 'options')
    return (
      <Modal title={roomName(r, a)}>
        <div className="menuList">
          <button onClick={() => a.open('pins')}>
            <Pin />
            Pinned messages
          </button>
          <button
            onClick={() => {
              a.act('mute', { id: r.id })
              a.close()
            }}
          >
            <BellOff />
            {a.me.muted.includes(r.id) ? 'Unmute' : 'Mute conversation'}
          </button>
          {a.me.guest && <button onClick={() => a.auth('Log in')}>Log in</button>}
          {r.owner === a.me.id && (
            <button onClick={() => a.open('newChat', { group: r })}>
              <Users />
              Edit group
            </button>
          )}
          {s && (
            <button onClick={() => a.open('serverSettings')}>
              <Settings />
              Server settings
            </button>
          )}
          {s && permit(s, a.me, 'channels') && (
            <button
              className="dangerText"
              onClick={() =>
                a.confirm(
                  'Delete channel?',
                  'Its messages will be removed.',
                  async () => {
                    await api('server', { op: 'deleteChannel', room: r.id, id: s.id })
                    a.home()
                  },
                  'Delete',
                )
              }
            >
              <Trash2 />
              Delete channel
            </button>
          )}
          {r.kind === 'group' && (
            <button
              className="dangerText"
              onClick={() =>
                a.confirm(
                  'Leave group?',
                  'You will need to be invited again.',
                  async () => {
                    await api('group', { room: r.id, leave: true })
                    a.go('friends')
                  },
                  'Leave',
                )
              }
            >
              <LogOut />
              Leave group
            </button>
          )}
        </div>
      </Modal>
    )
  return null
}
