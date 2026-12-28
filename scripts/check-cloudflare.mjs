import { chromium, request } from '@playwright/test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { TOTP } from 'otpauth'
import { config } from './cluster.mjs'

const remote = process.argv.includes('--public')
const cwd = JSON.parse(readFileSync('.svelte-kit/cloudflare/worker/wrangler.json', 'utf8'))
const base = remote ? cwd.vars.SHOP_ORIGIN : 'https://127.0.0.1:8796'
const file = '.local/cf-probe.vars'
let server, owner, browser, api
try {
  if (!remote) {
    const db = config()
    assert.equal(db.host, '127.0.0.1')
    assert.equal(db.port, 55449)
    owner = JSON.parse(readFileSync('.local/owner.json', 'utf8'))
    const vars = {
      STAGE: 'local',
      SHOP_ORIGIN: base,
      CF_DATABASE_URL:
        'postgres://shore:' + encodeURIComponent(db.password) + '@127.0.0.1:55449/postgres',
      CF_OWNER_EMAIL: owner.email.toUpperCase(),
      OWNER_ID: owner.id,
      OWNER_TOTP_SECRET: owner.secret,
      CF_OWNER_PASSWORD_SHA256: createHash('sha256').update(owner.password).digest('hex').toUpperCase(),
    }
    writeFileSync(
      file,
      Object.entries(vars)
        .map(([k, v]) => k + '=' + v)
        .join('\n'),
      { mode: 0o600, flag: 'wx' },
    )
    server = spawn(
      process.execPath,
      [
        'node_modules/wrangler/bin/wrangler.js',
        'dev',
        '--local',
        '--port',
        '8796',
        '--ip',
        '127.0.0.1',
        '--upstream-protocol',
        'https',
        '--local-protocol',
        'https',
        '--env-file',
        file,
        '--no-show-interactive-dev-session',
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
      },
    )
    for (const stream of [server.stdout, server.stderr])
      stream.on('data', (chunk) => {
        for (const line of chunk.toString().split('\n'))
          if (
            /ERROR|Error:|Ready on|Unknown argument|not recognized|exception/i.test(line) &&
            !/SECRET|OWNER|DATABASE|postgres:\/\//i.test(line)
          )
            console.log(line.slice(0, 180))
      })
  }
  api = await request.newContext({ baseURL: base, ignoreHTTPSErrors: !remote })
  if (!remote)
    for (let i = 0; i < 50; i++) {
      if (server.exitCode !== null) throw Error('Worker exited early')
      if (await api.get('/robots.txt', { timeout: 1000 }).catch(() => null)) break
      await sleep(500)
    }
  async function check(path, expected = 200, body, origin = base) {
    const res = await api.fetch(path, {
      method: body ? 'POST' : 'GET',
      data: body,
      maxRedirects: 0,
      // Retry only connection resets on read-only probes, never status failures or POSTs.
      maxRetries: remote && !body ? 2 : 0,
      headers: body ? { origin } : {},
    })
    console.log(res.status(), path)
    assert.equal(res.status(), expected, path)
    return res
  }
  const home = await check('/')
  assert.match(home.headers()['x-robots-tag'] || '', /noindex/)
  assert.ok(home.headers()['content-security-policy'])
  assert.match(home.headers()['cache-control'], /no-store/)
  assert.equal(home.headers()['x-frame-options'], 'DENY')
  assert.match(await (await check('/robots.txt')).text(), /Disallow: \/\s*$/)
  await check('/health')
  await check('/sitemap.xml')
  for (const path of [
    '/shop',
    '/search?q=fish',
    '/cart',
    '/delivery',
    '/login',
    '/checkout',
    '/account',
    '/orders',
    '/admin/login',
  ])
    await check(path)
  await check('/admin', 303)
  assert.equal((await (await check('/api/me')).json()).data, null)
  await check('/api/admin/dashboard', 403, {})
  await check('/api/admin/payments/refund', 403, {})
  await check('/api/place', 401, {})
  await check('/api/me', 403, {}, 'https://other.invalid')
  if (!remote) {
    await check('/api/payments/webhook', 403, {})
    await check('/product/rohu')
    const login = { email: owner.email, password: owner.password }
    const expired = await check('/api/admin/totp', 400, { code: '000000' })
    assert.equal((await expired.json()).code, 'EXPIRED')
    await check('/api/admin/password', 403, { ...login, password: 'invalid-fixture' })
    const challenge = await check('/api/admin/password', 200, login)
    assert.equal((await challenge.json()).data.secret, '')
    await check('/api/admin/dashboard', 403, {})
    const code = new TOTP({ secret: owner.secret }).generate()
    await check('/api/admin/totp', 200, { code })
    await check('/admin', 200)
    await check('/api/admin/dashboard', 200, {})
    await check('/api/admin/logout', 200, {})
    await check('/api/admin/dashboard', 403, {})
    await check('/api/admin/password', 200, login)
    await check('/api/admin/totp', 403, { code })
    await check('/admin', 303)
  }
  browser = await chromium.launch()
  if (!remote) {
    const form = await browser.newPage({ ignoreHTTPSErrors: true })
    await form.goto(base + '/admin/login')
    await form.getByLabel('Email').fill(owner.email)
    await form.getByLabel('Password').fill('invalid-fixture')
    await form.getByRole('button', { name: 'Continue' }).click()
    const alert = form.getByRole('alert')
    await alert.filter({ hasText: 'Email or password not accepted' }).waitFor()
    await form.getByLabel('Password').fill('a'.repeat(64))
    await form.getByRole('button', { name: 'Continue' }).click()
    await alert.filter({ hasText: 'Cloudflare hash' }).waitFor()
    await form.getByLabel('Password').fill(owner.password)
    await form.getByRole('button', { name: 'Continue' }).click()
    await form.getByLabel('Authenticator code').waitFor()
    await form.close()
  }
  const page = await browser.newPage({ ignoreHTTPSErrors: !remote })
  let issues = 0
  page.on('pageerror', () => issues++)
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('hydration_mismatch')) issues++
  })
  page.on('response', (r) => {
    if (r.status() >= 400) {
      console.log(r.status(), new URL(r.url()).pathname)
      issues++
    }
  })
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 860 })
    await page.goto(base + '/', { waitUntil: 'networkidle' })
    assert.ok(!(await page.getByText('Menu temporarily unavailable').count()))
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await page.goto(base + '/shop', { waitUntil: 'networkidle' })
    await page.reload({ waitUntil: 'networkidle' })
    const product = page.locator('a[href^="/product/"]').first()
    if (await product.count()) {
      await product.click()
      await page.waitForLoadState('networkidle')
      assert.ok(
        await page.evaluate(() =>
          [...document.images].every((i) => i.loading === 'lazy' || i.naturalWidth > 0),
        ),
      )
    } else if (!remote) throw Error('Missing local product')
  }
  assert.equal(issues, 0, 'Browser errors')
  console.log('Worker probes passed')
} finally {
  await browser?.close()
  await api?.dispose()
  if (server) {
    server.kill()
    unlinkSync(file)
  }
}
