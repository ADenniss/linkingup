import { runtime, get, put, check, required, clean, uniq, remove, quota, del, uid, rows } from './store.js'
import {
  botBy,
  botView,
  photo,
  can,
  inServer,
  notify,
  post,
  audit,
  invalidate,
  mainRoom,
  push,
} from './domain.js'
import { games } from './catalog.js'
import { triggers, conditions, actions, sensitive, botTypes, tracks } from '../shared.js'
import { DateTime } from 'luxon'
import { randomInt } from 'node:crypto'

const pick = (list) => (list.length ? list[randomInt(list.length)] : null)
const permsFor = (rules) =>
  uniq(rules.flatMap((r) => r.actions.map((a) => sensitive[a.type]).filter(Boolean)))
function validate(b) {
  check(Array.isArray(b.rules) && b.rules.length && b.rules.length <= 20, 'Add 1–20 behaviours.', 400)
  return b.rules.map((r) => {
    check(
      triggers.includes(r.when) &&
        conditions.includes(r.if) &&
        Array.isArray(r.actions) &&
        r.actions.length &&
        r.actions.length <= 12,
      'Check the behaviour settings.',
      400,
    )
    const command = clean(r.command).replace(/^\//, '').toLowerCase()
    if (r.when === 'command')
      check(/^[\w-]{1,32}$/.test(command), 'Commands need 1–32 letters, digits, underscores or dashes.', 400)
    if (r.when === 'timer')
      check(Number(command) >= 5 && Number(command) <= 10080, 'Use a timer between 5 and 10080 minutes.', 400)
    return {
      when: r.when,
      command,
      if: r.if,
      match: clean(r.match),
      cooldown: Math.max(1, Math.min(86400, Number(r.cooldown) || 1)),
      actions: r.actions.map((a) => {
        check(actions.includes(a.type), 'Unknown action', 400)
        return { type: a.type, value: clean(a.value, 600) }
      }),
    }
  })
}
export function botAction(u, b) {
  const old = botBy(b.id)
  if (b.op === 'install') {
    const s = inServer(u, b.server, 'bots')
    check(
      old &&
        !old.hidden &&
        (old.owner === u.id ||
          (!old.demo &&
            (old.visibility === 'public' ||
              (old.visibility === 'unlisted' && b.token && b.token === old.token)))),
      'This bot is unavailable.',
    )
    s.bots[old.id] = { perms: old.perms, installed: Date.now() }
    audit(s, u.name + ' installed ' + old.name)
    invalidate(s.users)
    return
  }
  if (b.op === 'uninstall') {
    const s = inServer(u, b.server, 'bots')
    delete s.bots[b.id]
    audit(s, u.name + ' removed a bot')
    invalidate(s.users)
    return
  }
  if (b.id) check(old?.owner === u.id)
  if (b.op === 'delete') {
    for (const s of rows('servers'))
      if (s.bots[b.id]) {
        delete s.bots[b.id]
        put('servers', s)
        invalidate(s.users)
      }
    del('bots', old.id)
    return
  }
  if (b.op === 'pause') {
    old.paused = !old.paused
    put('bots', old)
    return
  }
  const rules = validate(b)
  if (!old) {
    const q = quota(u)
    check(
      q.unlimited || u.used < 3,
      'All three creations used this week. You can still edit existing bots.',
      409,
    )
    u.used++
    put('users', u)
  }
  const bot = put('bots', {
    ...old,
    id: old?.id || uid(),
    owner: u.id,
    token: old?.token || uid(),
    updated: Date.now(),
    demo: !!u.guest,
    name: required(b.name, 36),
    avatar: photo(b.avatar, u) || 'a14',
    banner: photo(b.banner, u),
    desc: clean(b.desc, 500),
    note: clean(b.note),
    category: botTypes.includes(b.category) ? b.category : 'Utilities',
    template: clean(b.template),
    color: clean(b.color, 7),
    visibility: ['public', 'private', 'unlisted', 'draft'].includes(b.visibility) ? b.visibility : 'draft',
    rules,
    perms: permsFor(rules),
  })
  if (!old) put('history', { user: u.id, name: bot.name, at: Date.now(), bot: bot.id })
  if (old)
    for (const s of rows('servers')) {
      if (!s.bots[bot.id]) continue
      if ((bot.visibility === 'private' || bot.visibility === 'draft') && s.owner !== u.id) {
        delete s.bots[bot.id]
        put('servers', s)
      } else if (bot.perms.some((p) => !s.bots[bot.id].perms.includes(p)))
        notify(s.owner, bot.name + ' needs new permissions. Review in Bot Store.')
      invalidate(s.users)
    }
  return botView(bot, u)
}
export function moderate(u, s, id, op, value) {
  check(
    can(s, u.id, 'moderate') &&
      id !== s.owner &&
      id !== u.id &&
      s.users.includes(id) &&
      (!can(s, id, 'moderate') || s.owner === u.id),
  )
  const v = get('users', id)
  if (op === 'timeout') s.timeouts[id] = Date.now() + Math.max(0, Math.min(604800, Number(value) || 0)) * 1000
  if (op === 'kick' || op === 'ban') {
    s.users = remove(s.users, id)
    delete s.assign[id]
    if (op === 'ban') s.banned = uniq([...s.banned, id])
  }
  notify(id, s.name + ' · ' + op + ' by ' + u.name)
  audit(s, u.name + ' · ' + op + ' · ' + v.name)
  invalidate(s.users, id)
}
function match(rule, ctx) {
  const { event, command, u, s, r, text } = ctx,
    t = DateTime.now().setZone(u.zone),
    v = rule.match.toLowerCase()
  if (event !== rule.when || (['command', 'button'].includes(event) && rule.command !== command)) return false
  return {
    always: true,
    role: s.assign[u.id]?.toLowerCase() === v || (!s.assign[u.id] && v === 'member'),
    contains: text.toLowerCase().includes(v),
    xp: (s.points[u.id]?.xp || 0) >= Number(v),
    coins: (s.points[u.id]?.coins || 0) >= Number(v),
    channel: r.name?.toLowerCase() === v,
    day: t.weekdayLong?.toLowerCase() === v,
    hour: t.hour === Number(v),
  }[rule.if]
}
function gameCard(v) {
  const list = games(),
    game = list.find((g) => g.title.toLowerCase() === v.toLowerCase() || g.id === v) || pick(list)
  return [game.title + ' · ' + game.genre, { game: game.id }]
}
function poll(v) {
  const parts = v
    .split('|')
    .map((x) => clean(x, 120))
    .filter(Boolean)
    .slice(0, 9)
  return [
    parts.shift() || 'Game night?',
    { poll: { options: parts.length >= 2 ? parts : ['Yes', 'No'], votes: {} } },
  ]
}
function leaderboard(s) {
  return (
    Object.entries(s.points)
      .filter(([id]) => s.users.includes(id))
      .sort((a, b) => b[1].xp - a[1].xp)
      .slice(0, 10)
      .map(([id, p], i) => `${i + 1}. ${get('users', id)?.name} · ${p.xp} XP`)
      .join('\n') || 'No XP recorded yet.'
  )
}
const botIdentity = (b) => ({ bot: { id: b.id, name: b.name, avatar: b.avatar, color: b.color } })
async function askAI(r, b, prompt) {
  if (!runtime().env.AI_URL)
    return post(r, b.id, 'AI is unavailable until the host connects a model.', botIdentity(b))
  try {
    const response = await fetch(runtime().env.AI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(runtime().env.AI_KEY ? { Authorization: 'Bearer ' + runtime().env.AI_KEY } : {}),
      },
      body: JSON.stringify({
        model: runtime().env.AI_MODEL || 'llama3.2',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 350,
        stream: false,
      }),
      signal: AbortSignal.timeout(30000),
    })
    const json = await response.json()
    const reply = required(json.choices?.[0]?.message?.content, 2000)
    if (get('servers', r.server)?.bots[b.id]) post(r, b.id, reply, botIdentity(b))
  } catch {
    post(r, b.id, 'The model did not respond. Try again later.', botIdentity(b))
  }
}
export function runBots(s, r, u, event, text = '', target = '', only = '', test = null) {
  if (!s || !r || !u) return
  const [head, ...rest] = text.split(/\s+/),
    args = rest.join(' '),
    command = head.replace(/^\//, '').toLowerCase()
  const now = Date.now(),
    p = (s.points[u.id] ||= { xp: 0, coins: 0 })
  let leveled = false
  for (const [id, installation] of Object.entries(s.bots)) {
    if (only && id !== only) continue
    const b = test?.bot || botBy(id)
    if (
      !b ||
      b.hidden ||
      b.paused ||
      b.visibility === 'draft' ||
      b.perms.some((x) => !installation.perms.includes(x))
    )
      continue
    const send = (value, data = {}) =>
      test
        ? test.messages.push({ text: value, ...data })
        : post(r, id, clean(value, 2000), { ...botIdentity(b), ...data })
    const gain = (amount) => {
      const before = Math.floor(p.xp / 100)
      p.xp += amount
      if (Math.floor(p.xp / 100) > before) {
        send(u.name + ' reached level ' + (1 + Math.floor(p.xp / 100)) + '! 🎉')
        leveled = true
      }
    }
    const resolveUser = () =>
      s.users.find((x) => get('users', x)?.handle === rest[0]?.replace(/^@/, '').toLowerCase())
    const draw = (v) => send((v || 'Giveaway') + ' · Winner: ' + get('users', pick(s.users))?.name + ' 🎉')
    function music(value) {
      const tune = tracks.includes(value) ? value : tracks[0]
      const list = (s.playlist ||= [])
      list.push(tune)
      s.playlist = list.slice(-12)
      send('Now playing · ' + tune, { audio: tune })
    }
    if (b.builtin) {
      if (id === 'wave' && event === 'join')
        send('Welcome to ' + s.name + ', ' + u.name + '! 👋\n' + (s.rules || ''))
      if (id === 'arcade' && event === 'release') send(...gameCard(text))
      if (id === 'level' && event === 'message' && (!p.last || p.last < now - 10000)) {
        gain(10)
        p.last = now
      }
      if (id === 'shield' && event === 'message') {
        const key = text.slice(0, 120)
        p.repeat = p.key === key && p.sent > now - 10000 ? (p.repeat || 1) + 1 : 1
        p.key = key
        p.sent = now
        if (p.repeat >= 4 && !can(s, u.id, 'moderate')) {
          s.timeouts[u.id] = now + 60000
          send(u.name + ' was timed out for repeated spam.')
        }
      }
      if (event !== 'command' || !b.commands.includes(command)) continue
      switch (command) {
        case 'play':
        case 'invitegame':
        case 'randomgame':
          send(...gameCard(args))
          break
        case 'games':
        case 'newgames':
          send(
            games()
              .slice(0, command === 'games' ? 50 : 5)
              .map((g) => g.title)
              .join(' · '),
            { hub: true },
          )
          break
        case 'poll':
          send(...poll(args))
          break
        case 'giveaway':
          draw(args)
          break
        case 'rank':
          send(`${u.name} · Level ${1 + Math.floor(p.xp / 100)} · ${p.xp} XP`)
          break
        case 'top':
        case 'leaderboard':
          send(leaderboard(s))
          break
        case 'balance':
          send(u.name + ' has ' + p.coins + ' coins.')
          break
        case 'daily':
          if (!p.claim || p.claim < now - 86400000) {
            p.coins += 25
            p.claim = now
            send('You earned 25 coins!')
          } else send('Come back tomorrow.')
          break
        case 'shop':
          send('Server badges · star ⭐ or crown 👑 · 50 coins each. Try /buy star')
          break
        case 'buy':
          if (p.coins >= 50 && ['star', 'crown'].includes(args)) {
            p.coins -= 50
            p.badge = args === 'star' ? '⭐' : '👑'
            send('New badge for ' + u.name + ' ' + p.badge)
          } else send('Check /shop and /balance.')
          break
        case 'music':
          music(args)
          break
        case 'queue':
          send(s.playlist?.join(' → ') || 'Use /music orbit, /music sunrise or /music chill.')
          break
        case 'pause':
          push(s.users, { type: 'pause', room: r.id })
          send('Playback paused.')
          break
        case 'skip':
          music(s.playlist?.shift() || pick(tracks))
          break
        case 'roll':
          send(u.name + ' rolled a ' + (randomInt(6) + 1) + ' 🎲')
          break
        case 'coin':
          send(pick(['Heads', 'Tails']))
          break
        case 'joke':
          send(
            pick([
              'Why was the computer cold? It left its Windows open.',
              'What do clouds wear? Thunderwear.',
            ]),
          )
          break
        case 'ask':
          runtime().background(askAI(r, b, args))
          break
        default: {
          const who = resolveUser()
          if (!who || !can(s, u.id, 'moderate')) send('Moderators can use /' + command + ' @username')
          else moderate(u, s, who, command, rest[1] || 60)
        }
      }
      continue
    }
    for (const [i, rule] of b.rules.entries()) {
      if (!match(rule, { event, command, u, s, r, text }) || (event === 'timer' && target !== String(i)))
        continue
      const key = u.id + ':' + i
      const timers = (installation.timers ||= {})
      if (timers[key] > now) continue
      timers[key] = now + rule.cooldown * 1000
      for (const a of rule.actions) {
        const v = a.value.replace(
          /\{(server|user|args|game|channel)\}/g,
          (_, k) => ({ server: s.name, user: u.name, args, game: text, channel: r.name })[k],
        )
        const amount = Math.max(0, Math.min(1000, Number(v) || 0))
        const role = s.roles[v]
        switch (a.type) {
          case 'say':
            send(v || 'Hello!')
            break
          case 'picture':
            if (/^https:\/\/\S+\.(gif|jpg|png|webp)$/i.test(v)) send(v)
            else send('Use a direct HTTPS image URL.')
            break
          case 'random':
            send(pick(v.split('|')))
            break
          case 'game':
            send(...gameCard(event === 'release' ? text : v))
            break
          case 'poll':
            send(...poll(v))
            break
          case 'giveaway':
            draw(v)
            break
          case 'audio':
            music(v)
            break
          case 'xp':
            gain(amount)
            break
          case 'coins':
            p.coins += amount
            break
          case 'button':
            send(v, { button: rule.command || 'go' })
            break
          case 'dm':
            if (test) send('Private · ' + v)
            else notify(u.id, b.name + ' · ' + v, r.id)
            break
          case 'ai':
            if (test) send('AI prompt · ' + v)
            else runtime().background(askAI(r, b, v))
            break
          case 'role':
          case 'removeRole':
            if (
              Object.hasOwn(s.roles, v) &&
              role &&
              !role.permissions.length &&
              !s.roles[s.assign[u.id]]?.permissions.length &&
              s.owner !== u.id
            ) {
              if (a.type === 'role') s.assign[u.id] = v
              else if (s.assign[u.id] === v) delete s.assign[u.id]
            }
            break
          default: {
            if (test) {
              send(a.type + ' · ' + u.name)
              break
            }
            const who = resolveUser()
            if (who && can(s, u.id, 'moderate')) moderate(u, s, who, a.type, amount || 60)
          }
        }
      }
      if (!test) {
        b.uses = (b.uses || 0) + 1
        put('bots', b)
      }
    }
  }
  if (!test) {
    put('servers', s)
    if (leveled && event !== 'level') runBots(s, r, u, 'level')
  }
}
export function tryBot(u, b) {
  const rules = validate(b),
    messages = [],
    bot = { id: 'test', rules, perms: permsFor(rules) }
  const s = {
    name: 'Practice',
    owner: u.id,
    users: [u.id],
    roles: {},
    assign: {},
    points: {},
    bots: { test: { perms: bot.perms } },
  }
  runBots(s, { name: 'general' }, u, b.event, clean(b.text, 500), String(b.index || 0), 'test', {
    bot,
    messages,
  })
  return { messages, points: s.points[u.id] }
}
export function timerTick() {
  for (const s of rows('servers'))
    for (const [id, inst] of Object.entries(s.bots)) {
      const b = get('bots', id)
      b?.rules.forEach((rule, i) => {
        if (rule.when !== 'timer') return
        const key = 'due' + i
        if (!inst[key] || inst[key] <= Date.now()) {
          const first = !inst[key]
          inst[key] = Date.now() + Number(rule.command) * 60000
          put('servers', s)
          if (!first) runBots(s, mainRoom(s), get('users', s.owner), 'timer', '', String(i), id)
        }
      })
    }
}
export function release(game) {
  for (const u of rows('users'))
    if (u.prefs.games) notify(u.id, 'New on Azza Games · ' + game.title, null, 'games')
  for (const s of rows('servers')) runBots(s, mainRoom(s), get('users', s.owner), 'release', game.title)
}
