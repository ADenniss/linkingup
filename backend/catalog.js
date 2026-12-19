import { load } from 'cheerio/slim'
import { get, put, rows, runtime, transaction, check } from './store.js'
import snapshot from './catalog.json' with { type: 'json' }

export function parse(html) {
  const $ = load(html),
    games = new Map()
  for (const card of $('a.game-card[href]')) {
    const a = $(card),
      url = new URL(a.attr('href'), 'https://azzagames.com/')
    if (
      url.protocol !== 'https:' ||
      !/^([a-z0-9-]+\.)*azzagames\.com$/.test(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      continue
    const id = String(a.attr('data-slug') || url.hostname.split('.')[0]).toLowerCase()
    const title = a.find('h3').text().trim(),
      tags = a
        .find('.tag-row span')
        .map((_, e) => $(e).text().trim())
        .get()
    if (!title || !/^[a-z0-9-]+$/.test(id)) continue
    const src = a.find('img').attr('src')
    const image = src
      ? new URL(src, url.origin === 'https://azzagames.com' ? url : 'https://azzagames.com/')
      : null
    games.set(id, {
      id,
      title,
      url: url.href,
      author: a.attr('data-author') || '',
      updated: a.attr('data-updated'),
      genre: a.find('.game-type').text().trim(),
      desc: a.find('.game-copy > p:not([class])').text().trim().replace(/\s+/g, ' '),
      tags,
      online: /online|multiplayer/i.test(tags.join()) || id === 'blockworld',
      image: image && /^https:\/\/([a-z0-9-]+\.)*azzagames\.com\//.test(image.href) ? image.href : null,
    })
  }
  const expected = Number.parseInt($('.collection-count').text().trim())
  check(games.size && (!expected || games.size === expected), 'Incomplete catalogue', 502)
  return [...games.values()]
}
export function games() {
  return rows('games', "WHERE body->>'removed' IS NULL ORDER BY body->>'updated' DESC")
}
export function seedCatalogue() {
  if (!games().length) for (const game of snapshot) put('games', game)
}
export function syncCatalogue(html, onNew = () => {}) {
  const parsed = parse(html)
  return transaction(() => {
    const added = []
    for (const game of parsed) {
      const old = get('games', game.id)
      game.added = old?.added || (!old ? Date.now() : 0)
      if (!old || JSON.stringify(old) !== JSON.stringify(game)) put('games', game)
      if (!old) added.push(game)
    }
    for (const old of games())
      if (!parsed.some((g) => g.id === old.id)) put('games', { ...old, removed: Date.now() })
    put('meta', { id: 'catalogue', at: Date.now() })
    for (const g of added) onNew(g)
    return added
  })
}
export function refresh(onNew) {
  const rt = runtime()
  if (!rt.busy)
    rt.busy = fetch('https://azzagames.com/', { signal: AbortSignal.timeout(12000), redirect: 'manual' })
      .then((r) => {
        check(r.ok, 'Azza Games unavailable', 502)
        return readCatalogue(r)
      })
      .then((html) => syncCatalogue(html, onNew))
      .finally(() => (rt.busy = null))
  return rt.busy
}

async function readCatalogue(r) {
  const reader = r.body.getReader(),
    decoder = new TextDecoder()
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return text + decoder.decode()
      check(text.length + value.length <= 2000000, 'Unexpected catalogue size', 502)
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
}
