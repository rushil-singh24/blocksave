// Hosts the public demo. Each visitor is told apart by a cookie, and /v/<visitor>/... opens the same copy on another device,
// so a shared link or a flyer's QR code works on a phone.
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import next from 'next'

process.env.PUBLIC_DEMO = '1'
const port = Number(process.env.PORT ?? 3000)
process.env.APP_URL ||= process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`
// After a form is sent, Next fetches the next page from itself. Behind a secure proxy it would try https on this plain http port and fail.
process.env.__NEXT_PRIVATE_ORIGIN = `http://localhost:${port}`

const COOKIE = 'blocksave_demo'
const visitor = (globalThis.blocksaveVisitor = new AsyncLocalStorage())
const known = (id) => globalThis.blocksaveVisitors?.has(id)
const secure = process.env.APP_URL.startsWith('https') ? '; Secure' : ''
const remember = (id) => `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure}`

const app = next({ dev: false, port })
await app.prepare()
const handle = app.getRequestHandler()

createServer((req, res) => {
  const url = req.url ?? '/'
  if (url === '/healthz') return res.end('ok')
  if (url.startsWith('/_next/')) return visitor.run({ id: 'assets' }, () => handle(req, res))

  const shared = /^\/v\/([a-z0-9]{16})(\/(?!\/)[^\\]*)?$/.exec(url)
  if (shared) {
    const [, id, path = '/'] = shared
    // An old link: that copy has been forgotten, so start again from the home page.
    res.writeHead(307, known(id) ? { Location: path, 'Set-Cookie': remember(id) } : { Location: '/' })
    return res.end()
  }
  let id = new RegExp(`(?:^|; )${COOKIE}=([a-z0-9]{16})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1]
  if (!id) {
    id = randomBytes(8).toString('hex')
    res.appendHeader('Set-Cookie', remember(id))
  }
  visitor.run({ id }, () => handle(req, res))
}).listen(port, () => console.log(`Public demo ready on ${process.env.APP_URL}`))
