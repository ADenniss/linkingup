import { createHmac, timingSafeEqual, createHash } from 'node:crypto'
const page = `<!doctype html><html lang="en"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>linkingup · Private preview</title>
<style>
*{box-sizing:border-box}body{background:radial-gradient(ellipse at 50% 15%,#2b234e,transparent 60%),#13141c;color:#f6f6fd;display:grid;place-items:center;margin:0;min-height:100dvh;font:15px system-ui,sans-serif}
main{width:min(410px,92vw);background:#1c1d27;border:1px solid #37374a;border-radius:24px;padding:35px;box-shadow:0 20px 60px #0003}b{font-size:27px;letter-spacing:-1.3px}span{color:#ac96ff}h1{margin:30px 0 10px;font-size:23px;letter-spacing:-.5px}p{color:#b8b6c9;margin:0 0 22px;line-height:1.55}input,button{display:block;width:100%;padding:14px;border-radius:11px;color:#fff;font:inherit;border:1px solid #ffffff1a;background:#14151e;margin-top:9px}button{background:#8061fc;font-weight:600;cursor:pointer;margin-top:17px}button:hover{background:#947aff}label{font-weight:600;font-size:13px}em{display:block;color:#ff9aab;margin:16px 0;font-style:normal}
</style>
<main><b>linking<span>up</span></b><h1>Private preview</h1><p>Enter your tester passphrase to open linkingup.</p>
<form method="post" action="/unlock"><label>Passphrase<input type="password" required name="key" autocomplete="current-password" maxlength="128"></label>
<!--error--><button>Continue</button></form></main></html>`
const digest = (x) => createHash('sha256').update(x).digest()
export const equal = (a, b) => !!a && !!b && timingSafeEqual(digest(a), digest(b))
const sign = (payload, env) => createHmac('sha256', env.COOKIE_KEY).update(payload).digest('base64url')
export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://azzagames.com https://*.azzagames.com; media-src 'self' blob:; connect-src 'self' wss://linkingup.azzagames.com ws://127.0.0.1:8792; frame-src https://*.azzagames.com https://azzagames.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
}
export async function gate(request, env) {
  const url = new URL(request.url),
    tls = url.protocol === 'https:',
    h = request.headers
  if (!tls && !['127.0.0.1', 'localhost'].includes(url.hostname))
    return new Response('HTTPS required', { status: 403 })
  // A public deployment never consults preview cookies, including old owner sessions.
  if (env.ACCESS === 'public') {
    if (!env.COHORT || env.COHORT === 'azza-private-test') return new Response('Unavailable', { status: 503 })
    return { role: 'public', until: Number.MAX_SAFE_INTEGER }
  }
  if (!env.TEST_KEY || !env.OWNER_KEY || !env.COOKIE_KEY)
    return new Response('Private preview is closed.', { status: 503, headers: privateHeaders })
  const name = tls ? '__Host-linkingup-preview' : 'local-preview'
  const token =
    h
      .get('Cookie')
      ?.split(/;\s*/)
      .find((v) => v.startsWith(name + '='))
      ?.split('=')[1] || ''
  const [role, exp, mac] = token.split('.')
  const submit = url.pathname === '/unlock' && request.method === 'POST'
  if (submit) {
    if (h.get('Origin') !== url.origin || !Number(h.get('content-length')) || +h.get('content-length') > 512)
      return new Response('Invalid request.', { status: 403 })
    const key = new URLSearchParams(await request.text()).get('key')
    const owner = equal(key, env.OWNER_KEY)
    if (owner || equal(key, env.TEST_KEY)) {
      const duration = owner ? 3600 : 86400,
        payload = (owner ? 'owner' : 'tester') + '.' + (Date.now() + duration * 1000)
      return new Response(null, {
        status: 303,
        headers: {
          ...privateHeaders,
          Location: '/',
          'Set-Cookie':
            name +
            '=' +
            payload +
            '.' +
            sign(payload, env) +
            '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
            duration +
            (tls ? '; Secure' : ''),
        },
      })
    }
  }
  if (!submit && Number(exp) > Date.now() && equal(mac, sign(role + '.' + exp, env)))
    return { role, until: Number(exp) }
  const html = (request.method === 'GET' && url.pathname === '/') || submit
  return new Response(
    html
      ? page.replace('<!--error-->', submit ? '<em>Check your passphrase and try again.</em>' : '')
      : 'Private preview',
    {
      status: submit ? 403 : html ? 200 : 401,
      headers: { ...privateHeaders, 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/plain' },
    },
  )
}
