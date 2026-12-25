import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'
import { resolve, join } from 'node:path'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { pool } from './cluster.mjs'
import assert from 'node:assert/strict'
const db = pool()
const root = resolve('.svelte-kit/cloudflare/worker'),
  assets = resolve('.svelte-kit/cloudflare/client')
for (const dir of [root, assets])
  for (const file of readdirSync(dir, { recursive: true }).filter((x) => x.endsWith('.js')))
    assert.doesNotMatch(readFileSync(join(dir, file), 'utf8'), /246810|owner\.json|55439/)
const modules = readdirSync(root, { recursive: true })
  .filter((f) => f.endsWith('.js'))
  .sort((a, b) => (a === 'index.js' ? -1 : b === 'index.js' ? 1 : 0))
  .map((f) => ({ type: 'ESModule', path: join(root, f) }))
const production = process.argv.includes('--production-lab')
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: '127.0.0.1',
    port: 8799,
    https: production,
    cf: false,
    modulesRoot: root,
    modules,
    compatibilityDate: '2026-06-01',
    compatibilityFlags: ['nodejs_compat'],
    bindings: {
      STAGE: production ? 'production' : 'preview',
      SHOP_ORIGIN: production ? 'https://127.0.0.1:8799' : 'https://preview.invalid',
      SUPABASE_URL: 'https://database.invalid',
      SERVICE_KEY: 'fixture',
      AUTH_KEY: 'fixture',
      OWNER_ID: crypto.randomUUID(),
    },
    serviceBindings: {
      ASSETS: async (request) => {
        const path = resolve(assets, '.' + new URL(request.url).pathname)
        if (!path.startsWith(assets) || !existsSync(path)) return new Response(null, { status: 404 })
        return new Response(readFileSync(path), {
          headers: {
            'cache-control': 'public,max-age=31536000,immutable',
            'content-type':
              {
                js: 'text/javascript',
                css: 'text/css',
                woff2: 'font/woff2',
                svg: 'image/svg+xml',
                webp: 'image/webp',
                json: 'application/json',
              }[path.split('.').pop()] || 'text/plain',
          },
        })
      },
    },
    outboundService: async (req) => {
      if (req.url !== 'https://database.invalid/rest/v1/rpc/market_api')
        throw Error('Unexpected outbound request')
      const { op, p, token } = await req.json()
      assert.equal(op, 'catalogue')
      const r = await db.query('select public.market_api($1,$2,$3) data', [op, p, token])
      return Response.json(r.rows[0].data)
    },
  }),
)
try {
  const base = await mf.ready
  for (const [path, txt] of [
    ['/', 'Rohu'],
    ['/product/rohu', '₹120'],
    ['/shop', 'Rohu'],
    ['/sitemap.xml', '/product/rohu'],
    ['/robots.txt', production ? 'Sitemap:' : 'Disallow: /'],
    ['/health', 'OK'],
  ]) {
    const res = await mf.dispatchFetch(new URL(path, base)),
      html = await res.text()
    console.log(res.status, path, html.length)
    assert.equal(res.status, 200)
    if (!html.includes(txt)) throw Error('Missing ' + txt + ' in ' + html.slice(0, 400))
  }
  if (process.argv.includes('--lab')) {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const { chromium } = await import('playwright')
    for (const [name, path] of [
      ['home', '/'],
      ['product', '/product/rohu'],
    ]) {
      const file = resolve('.local/' + name + (production ? '-prod' : '') + '-lh.json')
      try {
        await promisify(execFile)(
          process.execPath,
          [
            'node_modules/lighthouse/cli/index.js',
            new URL(path, base).href,
            '--quiet',
            '--output=json',
            '--output-path=' + file,
            '--chrome-flags=--headless --disable-gpu --ignore-certificate-errors',
            '--only-categories=performance,accessibility,seo',
          ],
          { env: { ...process.env, CHROME_PATH: chromium.executablePath() }, windowsHide: true },
        )
      } catch (e) {
        console.log(e.stderr?.slice(-600))
        if (!existsSync(file)) throw e
      }
      const r = JSON.parse(readFileSync(file))
      console.log(
        name,
        Object.fromEntries(Object.entries(r.categories).map(([k, v]) => [k, v.score * 100])),
      )
      console.log(
        Object.fromEntries(
          [
            'largest-contentful-paint',
            'cumulative-layout-shift',
            'total-blocking-time',
            'total-byte-weight',
          ].map((k) => [k, r.audits[k].numericValue]),
        ),
      )
      console.log(
        Object.values(r.audits)
          .filter((a) => a.score === 0)
          .map((a) => a.id),
      )
    }
  }
  if (process.argv.includes('--serve')) {
    console.log('Local Worker', base.origin)
    await new Promise((r) => process.once('SIGINT', r))
  }
} finally {
  await mf.dispose()
  await db.end()
}
