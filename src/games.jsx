import { useEffect, useRef } from 'react'
import {
  Gamepad2,
  Heart,
  Play,
  ExternalLink,
  Maximize,
  Minimize,
  Share2,
  X,
  Shuffle,
  Trophy,
} from 'lucide-react'
import {
  api,
  useApp,
  Modal,
  SearchBox,
  Icon,
  GameArt,
  Tabs,
  Empty,
  duration,
  Review,
  words,
  useRemote,
  CheckRow,
  Avatar,
} from './ui.jsx'
import { PageTop } from './accounts.jsx'
const average = (g) =>
  g.reviews?.length ? (g.reviews.reduce((n, r) => n + r.stars, 0) / g.reviews.length).toFixed(1) : null
function start(a, g) {
  if (a.player && a.player.id !== g.id && !confirm('Close your current game? Unsaved progress may be lost.'))
    return
  if (a.player?.id !== g.id) void a.act('game', { op: 'start', id: g.id })
  a.play(g)
}
export function Games() {
  const a = useApp(),
    u = a.me,
    q = a.where.q || '',
    set = (q) => a.select({ q }, 'memory'),
    tab = a.where.tab || 'All games',
    select = (tab) => a.select({ tab })
  const pick = (g) => a.open('game', { id: g.id })
  const featured = a.games.find((g) => g.id === 'blockworld') || a.games[0]
  const playing = Object.values(a.peers).filter((v) => u.friends.includes(v.id) && v.game)
  const today = a.games[Math.floor(Date.now() / 86400000) % a.games.length]
  const list = a.games.filter(
    (g) =>
      words([g.title, g.author, g.genre, ...g.tags].join(' '), q) &&
      ({
        'Recently played': u.play[g.id],
        Multiplayer: g.online,
        Favourites: u.fav.includes(g.id),
        'Friends playing': playing.some((v) => v.game === g.id),
      }[tab] ??
        tab !== 'Recently played'),
  )
  if (tab === 'Recently played') list.sort((a, b) => u.play[b.id].last - u.play[a.id].last)
  if (tab === 'New releases') list.sort((a, b) => (b.added || 0) - (a.added || 0))
  return (
    <>
      <PageTop title="Game Hub">
        <Icon
          icon={Shuffle}
          label="Random game"
          onClick={() => pick(a.games[Math.floor(Math.random() * a.games.length)])}
        />
      </PageTop>
      <div className="scroll">
        <div className="inner stack">
          {featured && (
            <div className="featured">
              <GameArt game={featured} />
              <div>
                <small>FEATURED · AZZA GAMES</small>
                <h1>{featured.title}</h1>
                <p>{featured.genre}</p>
                <div className="row">
                  <button className="primary" onClick={() => start(a, featured)}>
                    <Play size={16} fill="currentColor" />
                    Play now
                  </button>
                  <button className="secondary" onClick={() => pick(featured)}>
                    Details
                  </button>
                </div>
              </div>
            </div>
          )}
          <div className="row spread wrap">
            <h2>
              Azza Games <span className="count">{a.games.length}</span>
            </h2>
            <SearchBox placeholder="Game, genre or creator" value={q} onChange={set} />
          </div>
          <Tabs
            tabs={[
              'All games',
              'Favourites',
              'Recently played',
              'Multiplayer',
              'Friends playing',
              'New releases',
              'My stats',
            ]}
            active={tab}
            change={select}
          />
          {tab === 'My stats' ? (
            <>
              <div className="card stack">
                <h3>Daily challenge</h3>
                <p>Play {today.title} for 5 minutes today.</p>
                <progress
                  value={Math.min(
                    300,
                    u.play[today.id]?.day === Math.floor(a.now / 86400000) ? u.play[today.id].daily || 0 : 0,
                  )}
                  max="300"
                />
                <button className="primary" onClick={() => pick(today)}>
                  Open challenge
                </button>
              </div>
              <h3>Achievements</h3>
              {[
                [1, 'First launch'],
                [5, 'Game explorer'],
                [15, 'Arcade regular'],
              ].map(([n, label]) => (
                <div className="row" key={n}>
                  <Trophy className={Object.keys(u.play).length >= n ? 'crown' : 'quiet'} />
                  {label}
                  <small>Play {n} different games</small>
                </div>
              ))}
              {Object.entries(u.play).map(([id, v]) => (
                <div className="row spread" key={id}>
                  <b>{a.games.find((g) => g.id === id)?.title || id}</b>
                  <small>
                    {v.starts} sessions · {duration(v.seconds)}
                  </small>
                </div>
              ))}
            </>
          ) : (
            <div className="cards">
              {list.map((g) => (
                <div key={g.id} className="card gameCard">
                  <button onClick={() => pick(g)}>
                    <GameArt game={g} />
                    <div className="cardBody">
                      <h3>{g.title}</h3>
                      <small>
                        {g.author} · {g.genre.split(' · ')[0]}
                      </small>
                      <div className="row wrap">
                        {g.online && <span className="tag">Online</span>}
                        {g.added > Date.now() - 604800000 && <span className="tag">New</span>}
                        {average(g) && <span>★ {average(g)}</span>}
                        {playing
                          .filter((v) => v.game === g.id)
                          .map((v) => (
                            <Avatar key={v.id} user={v} size={23} />
                          ))}
                      </div>
                    </div>
                  </button>
                  <Icon
                    icon={Heart}
                    className={'fav ' + (u.fav.includes(g.id) ? 'loved' : '')}
                    label={u.fav.includes(g.id) ? 'Remove favourite' : 'Favourite'}
                    onClick={() => a.act('game', { op: 'fav', id: g.id })}
                  />
                </div>
              ))}
            </div>
          )}
          {!list.length && tab !== 'My stats' && <Empty icon={Gamepad2} title="No games here yet" />}
          <small>
            {a.synced
              ? 'Last catalogue sync · ' + new Date(a.synced).toLocaleString()
              : 'Saved Azza Games catalogue'}{' '}
            ·{' '}
            <a href="https://azzagames.com/" target="_blank" rel="noreferrer">
              azzagames.com ↗
            </a>
          </small>
        </div>
      </div>
    </>
  )
}
export function GameModal() {
  const a = useApp(),
    g = a.games.find((g) => g.id === a.modal.id),
    friends = !!a.modal.friends,
    set = (friends) => a.changeModal({ friends }),
    [scores] = useRemote('scores', { game: a.modal.id, friends })
  if (!g) return <Modal title="No longer available" />
  return (
    <Modal title={g.title}>
      <div className="stack">
        <GameArt game={g} className="gameCover" />
        <small>
          {g.genre} · by {g.author}
        </small>
        <p>{g.desc}</p>
        <div className="row wrap">
          {g.tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </div>
        <div className="row wrap">
          <button className="primary" onClick={() => start(a, g)}>
            <Play size={16} />
            Play now
          </button>
          <button
            className="secondary"
            onClick={() => a.open('share', { game: g, text: 'Join me for ' + g.title + '!' })}
          >
            Invite friends
          </button>
          <Icon
            icon={Heart}
            label="Favourite"
            className={a.me.fav.includes(g.id) ? 'loved' : ''}
            onClick={() => a.act('game', { op: 'fav', id: g.id })}
          />
          <a href={g.url} target="_blank" rel="noreferrer" aria-label="Open in new tab">
            <ExternalLink size={18} />
          </a>
        </div>
        <small>
          {g.tags.join().includes('Touch') ? 'Touch supported' : 'Browser game · controls vary by game'} ·{' '}
          {duration(a.me.play[g.id]?.seconds)} played here
        </small>
        <details open={!!a.modal.leaders}>
          <summary
            onClick={(e) => {
              e.preventDefault()
              a.changeModal({ leaders: !a.modal.leaders })
            }}
          >
            Leaderboards & tournaments
          </summary>
          <CheckRow label="Friends only" value={friends} change={set} />
          {!scores?.length && <p>No scores received from this game yet.</p>}
          {scores?.map((x, i) => (
            <p key={x.id}>
              {i + 1}. {x.name} · {x.score}
            </p>
          ))}
          <button
            className="secondary"
            onClick={() =>
              a.open('share', {
                game: g,
                tournament: true,
                text: '🏆 ' + g.title + ' tournament · Share your best run!',
              })
            }
          >
            Invite to a tournament
          </button>
        </details>
        <Review target={g} game />
      </div>
    </Modal>
  )
}
export function Player() {
  const a = useApp(),
    g = a.player,
    ref = useRef()
  useEffect(() => {
    const tick = setInterval(() => {
      if (!document.hidden && !ref.current?.classList.contains('mini'))
        api('game', { op: 'tick', id: g.id }).catch(() => {})
    }, 30000)
    function close() {
      fetch('/api/do/game', {
        keepalive: true,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Linkingup': '1' },
        body: JSON.stringify({ op: 'stop', id: g.id }),
      }).catch(() => {})
    }
    window.addEventListener('pagehide', close)
    return () => {
      clearInterval(tick)
      window.removeEventListener('pagehide', close)
    }
  }, [])
  return (
    <section ref={ref} className={'player ' + (a.mini ? 'mini' : '')}>
      <header className="row">
        <button className="row grow" onClick={() => a.setMini(false)}>
          <Gamepad2 size={20} />
          <b className="ellipsis">{g.title}</b>
        </button>
        {!a.mini && (
          <>
            <Icon icon={Share2} label="Invite friends" onClick={() => a.open('share', { game: g })} />
            <a
              className="icon"
              aria-label="Open in new tab"
              title="Open in new tab"
              href={g.url}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={18} />
            </a>
            <Icon
              icon={Maximize}
              label="Fullscreen"
              onClick={() =>
                document.fullscreenElement ? document.exitFullscreen() : ref.current.requestFullscreen()
              }
            />
          </>
        )}
        <Icon
          icon={a.mini ? Maximize : Minimize}
          label={a.mini ? 'Restore game' : 'Minimise game'}
          onClick={() => a.setMini(!a.mini)}
        />
        <Icon
          icon={X}
          label="Close game"
          onClick={() => {
            a.act('game', { op: 'stop', id: g.id })
            a.play(null)
          }}
        />
      </header>
      <iframe
        src={g.url}
        title={g.title}
        allow="fullscreen; gamepad; autoplay"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals"
        allowFullScreen
      />
      <small>
        Game not loading?{' '}
        <a href={g.url} target="_blank" rel="noreferrer">
          Play on Azza Games ↗
        </a>
      </small>
    </section>
  )
}
