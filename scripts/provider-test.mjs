// No real network calls. Outbound fetch is bound to this test harness.
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'
import { resolve, join } from 'node:path'
import { readdirSync } from 'node:fs'
import { pool, migrate, config } from './cluster.mjs'
import pg from 'pg'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const root = resolve('.svelte-kit/cloudflare/worker')
const modules = readdirSync(root, { recursive: true })
  .filter((f) => f.endsWith('.js'))
  .sort((a, b) => (a === 'index.js' ? -1 : b === 'index.js' ? 1 : 0))
  .map((f) => ({ type: 'ESModule', path: join(root, f) }))
const admin = pool(),
  database = 'provider_' + randomUUID().replaceAll('-', '')
await admin.query('create database ' + database)
const db = new pg.Client({ ...config(), database })
await db.connect()
const origin = 'https://shop.invalid'
const env = {
  SHOP_ORIGIN: origin,
  STAGE: 'production',
  SUPABASE_URL: 'https://database.invalid',
  AUTH_KEY: 'test',
  SERVICE_KEY: 'test',
  OWNER_ID: randomUUID(),
  MSG91_WIDGET: 'fixture',
  MSG91_KEY: 'fixture',
  SMS_CHANNEL: 'sms-test',
  WHATSAPP_CHANNEL: 'wa-test',
  TURNSTILE_SITE: 'fixture',
  TURNSTILE_SECRET: 'fixture',
  OTP_VERIFIED: 'yes',
}
const phone = '9000000001'
let mismatch = true,
  outage = false,
  wrongHost = false,
  channel = '',
  sends = 0
async function outboundService(req) {
  if (req.url === env.SUPABASE_URL + '/rest/v1/rpc/market_api') {
    const { op, p, token } = await req.json()
    try {
      return Response.json(
        (await db.query('select public.market_api($1,$2,$3) data', [op, p, token])).rows[0].data,
      )
    } catch (e) {
      return Response.json({ message: e.message }, { status: 400 })
    }
  }
  if (req.url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return Response.json({
      success: true,
      hostname: wrongHost ? 'invalid.invalid' : 'shop.invalid',
      action: 'login',
    })
  if (req.url.startsWith('https://api.msg91.com/api/v5/widget/')) {
    if (outage) return new Response('offline', { status: 503 })
    const p = await req.json()
    switch (req.url.split('/').pop()) {
      case 'sendOtp':
        sends++
        assert.equal(p.identifier, '91' + phone)
        return Response.json({ type: 'success', message: 'request' })
      case 'retryOtp':
        channel = p.retryChannel
        assert.equal(p.reqId, 'request')
        return Response.json({ type: 'success', message: 'retry' })
      case 'verifyOtp':
        assert.equal(p.reqId, 'retry')
        return Response.json({ type: 'success', message: 'proof' })
      case 'verifyAccessToken':
        assert.equal(p['access-token'], 'proof')
        return Response.json({ type: 'success', identifier: mismatch ? '919000000002' : '91' + phone })
    }
  }
  throw Error('Unexpected outbound request')
}
const worker = (bindings) =>
  new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      cf: false,
      modulesRoot: root,
      modules,
      compatibilityDate: '2026-06-01',
      compatibilityFlags: ['nodejs_compat'],
      bindings,
      outboundService,
    }),
  )
let mf = worker({ ...env, MSG91_KEY: '' })
async function post(action, p, cookie = '') {
  const body = JSON.stringify(p)
  return mf.dispatchFetch(origin + '/api/' + action, {
    method: 'POST',
    body,
    headers: {
      origin,
      cookie,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
      'cf-connecting-ip': '127.0.0.1',
    },
  })
}
const input = { phone, channel: 'whatsapp', captcha: 'test' },
  code = { code: '123456' }
try {
  await migrate(db)
  assert.equal((await post('send', input)).status, 503)
  await mf.dispose()
  mf = worker(env)
  wrongHost = true
  assert.equal((await post('send', input)).status, 400)
  wrongHost = false
  assert.equal(sends, 0)
  const r = await post('send', input)
  assert.equal(r.status, 200)
  const cookie = r.headers.get('set-cookie').split(';')[0]
  assert.equal(sends, 1)
  assert.equal((await post('send', input, cookie)).status, 429)
  await db.query("delete from market.limits where bucket like 'delay%'")
  const sms = await post('send', { ...input, channel: 'sms' }, cookie)
  assert.equal(sms.status, 200)
  assert.equal(channel, 'sms-test')
  const retry = sms.headers.get('set-cookie').split(';')[0]
  assert.equal((await post('verify', code, retry)).status, 400)
  mismatch = false
  const verified = await post('verify', code, retry)
  assert.equal(verified.status, 200)
  const session = verified.headers.getSetCookie().find((c) => c.startsWith('customer='))
  assert.match(session, /HttpOnly/i)
  assert.match(session, /SameSite=Lax/i)
  assert.match(session, /Secure/i)
  assert.equal((await post('verify', code, retry)).status, 400)
  await db.query("delete from market.limits where bucket like 'delay%'")
  outage = true
  assert.equal((await post('send', input)).status, 503)
  assert.equal((await db.query('select count(*)::int n from market.customers')).rows[0].n, 1)
  console.log(
    'Worker provider fixtures passed. Invalid configuration, hostname mismatch, retry, phone mismatch, secure cookie, replay and outage.',
  )
} finally {
  await mf.dispose()
  await db.end()
  await admin.query('drop database ' + database)
  await admin.end()
}
