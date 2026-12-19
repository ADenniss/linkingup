import { get, put, uid } from './store.js'
import { userDefaults, makeServer } from './domain.js'
import { names } from '../shared.js'

export function demo(zone) {
  const u = userDefaults('guest_' + uid().slice(0, 7), 'Alex', 'a0', zone)
  u.guest = true
  const people = names.map((name, i) => {
    const id = 'sample' + i
    if (!get('users', id))
      put('users', {
        ...userDefaults('sample_' + i, name, 'a' + i, 'UTC'),
        id,
        sample: true,
        status: [
          'online',
          'online',
          'online',
          'online',
          'idle',
          'online',
          'invisible',
          'dnd',
          'online',
          'online',
          'idle',
          'invisible',
          'online',
          'online',
          'online',
          'online',
        ][i],
        game: { 2: 'blockworld', 3: 'blockworld', 7: 'chess' }[i],
        note: { 1: 'Designing worlds', 5: 'Listening to music' }[i],
        color: ['#a994ff', '#ff91b5', '#5ad7bb', '#8ab4ff', '#ffbd73', '#c09cff'][i % 6],
      })
    return id
  })
  u.friends = people.slice(1, 10)
  u.incoming = people.slice(10, 12)
  put('users', u)
  const now = Date.now(),
    time = (m) => now - m * 60000
  const chat = (r, who, text, minutes, extra = {}) =>
    put('messages', {
      at: time(minutes),
      room: r.id,
      from: who === 0 ? u.id : people[who],
      text,
      reactions: {},
      ...extra,
    })
  const group = put('rooms', {
    kind: 'group',
    name: 'Pixel Lounge',
    icon: 'w0',
    owner: u.id,
    users: [u.id, ...people.slice(1, 6)],
  })
  for (const [i, w] of [3, 7, 5, 2, 6].entries()) chat(group, 1 + i, '', 1800 - i * 15, { art: 'w' + w })
  chat(group, 3, 'Who’s up for some Block World tonight? 👀', 12)
  chat(group, 1, 'Count me in! Just finished the new spawn island ✨', 10, {
    art: 'realm',
    reactions: { '🔥': [u.id, people[2], people[3], people[4]], '💜': [people[5], people[2]] },
  })
  chat(group, 2, 'No way, that looks incredible 😮', 8)
  chat(group, 0, 'The floating islands are so good. How long did that take?', 6)
  chat(group, 1, 'About 6 hours and way too much coffee ☕', 4, {
    reactions: { '😂': [people[3], people[4]] },
  })
  chat(group, 4, 'I’m hopping on now, save me a spot!', 1)
  u.seen[group.id] = now
  for (const [i, text, m, unread] of [
    [1, 'Sent you a photo 📷', 4, 2],
    [3, 'Ready when you are!', 18, 0],
    [5, 'Did you see the new update?', 42, 1],
    [2, 'That was so close 😂', 68, 0],
    [7, 'Catch you tomorrow!', 190, 0],
    [6, 'Check this out', 1490, 0],
    [8, 'Let’s play again soon', 2900, 0],
    [9, 'See you online!', 4400, 0],
  ]) {
    const r = put('rooms', { kind: 'dm', users: [u.id, people[i]] })
    if (unread === 2) chat(r, i, 'Here’s my new wallpaper', m + 1)
    chat(r, i, text, m, i === 1 ? { art: 'w2' } : {})
    if (!unread) u.seen[r.id] = now
  }
  const other = put('rooms', {
    kind: 'group',
    name: 'After Hours',
    icon: 'w6',
    owner: u.id,
    users: [u.id, people[2], people[6], people[7]],
  })
  chat(other, 2, 'See you at 8', 96)
  u.seen[other.id] = now
  for (const [i, name] of ['Azza Games', 'Night Shift', 'Campfire', 'Orbit'].entries()) {
    const { server: s, main } = makeServer(u, {
      name,
      icon: ['a9', 'w4', 'w1', 'w8'][i],
      desc: [
        'A place to play together.',
        'Late night gaming.',
        'Share your favourite builds.',
        'Space, games and art.',
      ][i],
    })
    s.users.push(...u.friends.slice(i, i + 5))
    s.bots.arcade = { perms: [] }
    s.bots.poll = { perms: [] }
    put('servers', s)
    put('rooms', { name: 'game-night', kind: 'gaming', category: 'Text channels', server: s.id })
    chat(main, i + 1, 'Welcome to ' + name + '! Try /games or /poll What next? | Block World | Chess', 90)
    u.seen[main.id] = now
  }
  return put('users', u)
}
