import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

// Exercise the built handler with the local Gen 3 backend only. Never inherit
// a remote database, merchant credentials, or an SMS provider from the shell.
for (const key of Object.keys(process.env)) {
  if (/^(AWS_|AMPLIFY_|RAZORPAY_|OWNER_|MSG91_|OTP_|PG|DATABASE_|SHORE_)/i.test(key))
    delete process.env[key]
}
const origin = 'https://shop.example.invalid'
Object.assign(process.env, {
  HOST: '127.0.0.1',
  PORT: '5189',
  AMPLIFY_BACKEND_URL: 'http://localhost:3001',
  AMPLIFY_BACKEND_PUBLISHABLE_KEY: 'hpk_v1.local',
  SHOP_ORIGIN: origin,
  STAGE: 'production',
})
const manifest = JSON.parse(readFileSync('.amplify/deployment-manifest.json', 'utf8'))
assert.equal(manifest.compute.default.runtime, 'NodeJs-24.x')
assert.ok(existsSync('.amplify/compute/default/' + manifest.compute.default.entrypoint))
await import('../.amplify/compute/default/handler.js')

async function check(path, status = 200, from) {
  const response = await fetch('http://127.0.0.1:5189' + path, {
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
    method: from ? 'POST' : 'GET',
    body: from ? '{}' : undefined,
    headers: {
      'x-forwarded-host': new URL(origin).host,
      'x-forwarded-proto': 'https',
      ...(from ? { origin: from, 'content-type': 'application/json' } : {}),
    },
  })
  assert.equal(response.status, status, path + ' returned ' + response.status)
  const body = await response.text()
  console.log(status, path)
  return { body, headers: response.headers }
}

try {
  assert.equal((await check('/health')).body, 'OK')
  const home = await check('/')
  assert.ok(home.headers.get('content-security-policy'))
  assert.ok(home.headers.get('strict-transport-security'))
  assert.equal(home.headers.get('x-frame-options'), 'DENY')
  assert.match(home.headers.get('cache-control'), /no-store/)
  assert.ok(home.body.includes('canonical') && home.body.includes(origin))
  const assets = [...home.body.matchAll(/(?:href|src)="\.?(\/_app\/[^"?]+)"/g)]
  assert.ok(assets.length)
  for (const [, path] of assets) assert.ok(existsSync('.amplify/static' + path), path)
  for (const route of [
    '/shop',
    '/search?q=fish',
    '/delivery',
    '/help',
    '/about',
    '/contact',
    '/policies',
    '/login',
    '/cart',
    '/checkout',
    '/addresses',
    '/account',
    '/orders',
    '/admin/login',
  ])
    await check(route)
  assert.equal((await check('/admin', 303)).headers.get('location'), '/admin/login')
  await check('/missing', 404)
  await check('/product/does-not-exist', 404)
  assert.ok((await check('/robots.txt')).body.includes(origin + '/sitemap.xml'))
  assert.ok((await check('/sitemap.xml')).body.includes(origin + '/shop'))
  assert.equal(JSON.parse((await check('/api/me')).body).data, null)
  await check('/api/orders', 401, origin)
  await check('/api/place', 401, origin)
  await check('/api/admin/dashboard', 403, origin)
  await check('/api/admin/payments/refund', 403, origin)
  await check('/api/payments/webhook', 403, origin)
  await check('/api/me', 403, 'https://other.invalid')
  console.log('Local Amplify checks passed')
  process.exit(0)
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
