import express from 'express'
import multer from 'multer'
import nodemailer from 'nodemailer'
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dir, snapshot } from './backend/local.js'
import { get, put, rows, uid, clean, check, transaction } from './backend/store.js'
import { invalidate, audience } from './backend/domain.js'
import { seedCatalogue, refresh } from './backend/catalog.js'
import { release, timerTick } from './backend/bots.js'
import { realtime } from './backend/realtime.js'
import { routes, rate, allowed, alertCors, cleanup } from './backend/api.js'

const root = fileURLToPath(new URL('.', import.meta.url))
const app = express(),
  http = createServer(app)
const port = Number(process.env.PORT || 4173),
  host = process.env.HOST || '127.0.0.1'
const site = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : ''
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; media-src 'self' blob:; connect-src 'self' ws: wss:; frame-src https://*.azzagames.com https://azzagames.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  if (site.startsWith('https:')) res.set('Strict-Transport-Security', 'max-age=31536000')
  if (req.path.startsWith('/api') || req.path.startsWith('/files/'))
    res.set('Cache-Control', 'private, no-store')
  const cors = alertCors(req.method, req.path, req.headers)
  if (cors) {
    res.set(cors)
    if (req.method === 'OPTIONS') return res.status(204).end()
    req.azzaAlerts = true
  }
  if (req.method === 'POST')
    check(
      (origin(req) || cors) && (req.headers['x-linkingup'] === '1' || req.path.startsWith('/hooks/')),
      'Invalid origin',
    )
  next()
})
app.use(express.json({ limit: '150kb' }))

app.use(['/api', '/files'], (req, res, next) => {
  if (req.originalUrl.split('?')[0] === '/api/auth') return next()
  req.user = authorise(req)
  check(req.user, 'Please sign in.', 401)
  next()
})
const { authorise, origin, session } = routes(app, {
  site,
  sendReset:
    process.env.SMTP_URL &&
    (async (to, link) => {
      await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
        from: process.env.MAIL_FROM,
        to,
        subject: 'Reset your linkingup password',
        text: 'Reset your password within 30 minutes at ' + link,
      })
    }),
})
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 ** 2, files: 1, fields: 3 },
})
app.post(
  '/api/file',
  (req, res, next) => {
    rate('upload' + req.user.id, 12)
    next()
  },
  upload.single('file'),
  (req, res) => {
    const f = req.file,
      type = f?.mimetype
    check(
      f?.size && allowed[type]?.some((prefix) => f.buffer.subarray(0, 10).toString('hex').startsWith(prefix)),
      'That file type is unsupported. Try a photo, clip, PDF, ZIP or text file.',
      400,
    )
    const id = uid()
    writeFileSync(dir + '/files/' + id, f.buffer, { mode: 0o600 })
    put('files', { id, user: req.user.id, name: clean(f.originalname, 100), type, at: Date.now() })
    res.json({ id, name: f.originalname, type })
  },
)
app.get('/files/:id', (req, res) => {
  const f = get('files', req.params.id)
  check(
    f &&
      (f.public ||
        f.user === req.user.id ||
        (f.room && audience(get('rooms', f.room)).includes(req.user.id))),
  )
  res.set('Content-Security-Policy', "default-src 'none'; sandbox")
  res.set('Content-Type', f.type)
  if (!/^(image|audio|video)\//.test(f.type)) res.attachment(f.name)
  res.sendFile(dir + '/files/' + (f.path || f.id))
})
app.use(express.static(resolve(root, 'dist')))
app.use((err, req, res, next) => {
  const status = err.status || (err instanceof multer.MulterError ? 400 : 500)
  if (status === 500) console.error(err)
  res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : err.message })
})
realtime(http, authorise, origin, session)
seedCatalogue()
if (process.env.OFFLINE !== '1') {
  const sync = () =>
    refresh(release)
      .then(() => invalidate(rows('users').map((x) => x.id)))
      .catch((e) => console.warn('Using saved Azza catalogue:', e.message))
  void sync()
  setInterval(sync, 300000).unref()
}
setInterval(() => {
  try {
    transaction(timerTick)
  } catch (e) {
    console.error(e)
  }
}, 30000).unref()
setInterval(cleanup, 3600000).unref()
setInterval(() => snapshot().catch(console.error), 86400000).unref()
http.listen(port, host, () =>
  console.log('linkingup running on ' + (site || 'http://' + host + ':' + http.address().port)),
)
