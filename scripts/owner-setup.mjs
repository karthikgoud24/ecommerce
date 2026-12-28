// First owner only. No public registration route and no secrets on the command line.
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { TOTP, Secret } from 'otpauth'
import QRCode from 'qrcode'
import pg from 'pg'
import { z } from 'zod'
import { enrollDialog, notify } from './owner-dialog.mjs'

const origin = 'https://ecommerce.gkarthikgoud2412.workers.dev'
const names = ['CF_OWNER_EMAIL', 'CF_OWNER_PASSWORD_SHA256', 'OWNER_ID', 'OWNER_TOTP_SECRET']
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
process.env.WRANGLER_SEND_METRICS = 'false'
process.env.WRANGLER_HIDE_BANNER = 'true'

function run(program, args, input) {
  const p = spawnSync(program, args, {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  if (p.status !== 0) throw Error('Command failed')
  return p.stdout.trim()
}
function wrangler(args, input) {
  return run(
    process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', ...args, '--name', 'ecommerce'],
    input,
  )
}
function activeBindings() {
  const deployments = JSON.parse(wrangler(['deployments', 'list', '--json']))
  const active = deployments.sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on))[0]
    .versions
  if (active.length !== 1 || active[0].percentage !== 100) throw Error('Unexpected deployment')
  const { resources } = JSON.parse(wrangler(['versions', 'view', active[0].version_id, '--json']))
  const bindings = new Map(resources.bindings.map((b) => [b.name, b]))
  if (
    bindings.get('SHOP_ORIGIN')?.text !== origin ||
    bindings.get('STAGE')?.text !== 'cloudflare' ||
    bindings.get('CF_DATABASE_URL')?.type !== 'secret_text'
  )
    throw Error('Unexpected Worker')
  return bindings
}
function emptyWorker() {
  const current = activeBindings()
  if (names.some((k) => current.has(k))) throw Error('Owner already configured')
  return current
}

async function connect() {
  // The existing encrypted runtime URL is readable only under the Windows user that saved it.
  const value = run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "$ErrorActionPreference='Stop'; $s=ConvertTo-SecureString -String (Get-Content -LiteralPath '.local/cf-secrets.dpapi' -Raw).Trim(); try { [Console]::Write((([Net.NetworkCredential]::new('shop',$s).Password | ConvertFrom-Json).CF_DATABASE_URL)) }finally { $s.Dispose() }",
  ])
  const u = new URL(value)
  if (
    u.protocol !== 'postgresql:' ||
    !u.hostname.endsWith('.neon.tech') ||
    u.pathname !== '/neondb' ||
    u.username !== 'cf_shop_runtime'
  )
    throw Error('Unexpected database')
  u.search = ''
  const client = new pg.Client({
    connectionString: u.href,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 12000,
    query_timeout: 15000,
  })
  await client.connect()
  return client
}
async function emptyDatabase(db) {
  const { rows } = await db.query(
    "select doc->>'name' as shop, not exists (select 1 from market.owners) as empty from market.settings",
  )
  if (rows.length !== 1 || rows[0].shop !== 'Karimnagar Fish Shop' || !rows[0].empty)
    throw Error('Unexpected store or existing owner')
}
let stage = 'checking the active Cloudflare store and existing owners'
async function check() {
  emptyWorker()
  const db = await connect()
  try {
    await emptyDatabase(db)
  } finally {
    await db.end()
  }
  console.log('Verified the Cloudflare storefront and empty owner table.')
}
async function activate(values) {
  stage = 'rechecking that no owner is configured'
  const before = emptyWorker()
  const db = await connect()
  try {
    await db.query('begin')
    await db.query('set local lock_timeout = 4000')
    await db.query('lock table market.owners in share row exclusive mode')
    await emptyDatabase(db)
    await db.query('insert into market.owners(id) values($1)', [values.OWNER_ID])
    stage = 'publishing owner secrets to Cloudflare'
    wrangler(['secret', 'bulk'], JSON.stringify(values))
    stage = 'confirming all Cloudflare bindings'
    const after = activeBindings()
    if (
      !names.every((k) => after.get(k)?.type === 'secret_text') ||
      ![...before].every(([k, v]) => after.get(k)?.type === v.type && after.get(k)?.text === v.text)
    )
      throw Error('Check bindings')
    stage = 'activating the owner in the shop database'
    await db.query('commit')
    const result = await db.query('select 1 from market.owners where id=$1 and active', [
      values.OWNER_ID,
    ])
    if (result.rowCount !== 1) throw Error('Check activation')
  } finally {
    // Closing rolls back uncommitted changes.
    await db.end()
  }
}
const mode = process.argv[2]
async function main() {
  if (process.platform !== 'win32' || !['--check', '--enroll', '--test-dialog'].includes(mode))
    throw Error('Choose setup mode')
  if (mode !== '--test-dialog') await check()
  if (mode === '--check') return
  stage = 'preparing the private enrollment window'
  const password = randomBytes(24).toString('base64url')
  const totp = new TOTP({
    issuer: 'Karimnagar Fish Shop',
    label: 'Shop owner',
    secret: new Secret({ size: 20 }),
    digits: 6,
    period: 30,
  })
  const qr = await QRCode.toDataURL(totp.toString(), { width: 280, margin: 4 })
  const props = { password, qr: qr.split(',')[1], email: '', notice: '' }
  if (mode === '--test-dialog') {
    if (enrollDialog(props, true) !== 'ready') throw Error('Dialog test failed')
    console.log('Local dialog and QR generation passed. No changes made.')
    return
  }
  console.log('Waiting for private enrollment on this computer.')
  const until = Date.now() + 20 * 60_000
  for (let i = 0; i < 10 && Date.now() < until; i++) {
    const reply = enrollDialog(props, false, Math.ceil((until - Date.now()) / 1000))
    if (!reply) {
      console.log('Setup cancelled. No changes made.')
      return
    }
    const { email, code } = JSON.parse(reply)
    props.email = email.trim().toLowerCase()
    if (!z.string().email().max(254).safeParse(props.email).success) {
      props.notice = 'Please enter a valid email address you control.'
      continue
    }
    if (!/^\d{6}$/.test(code) || totp.validate({ token: code, window: 1 }) === null) {
      props.notice = 'Use the current six digits from the Shop owner entry. Check your phone clock.'
      continue
    }
    if (Date.now() >= until) break
    console.log('Authenticator verified locally. Configuring the first owner.')
    await activate({
      OWNER_ID: randomUUID(),
      CF_OWNER_EMAIL: props.email,
      CF_OWNER_PASSWORD_SHA256: createHash('sha256').update(password).digest('hex'),
      OWNER_TOTP_SECRET: totp.secret.base32,
    })
    console.log('Owner active. Cloudflare bindings and database row verified.')
    notify(
      'Owner access is active. Sign in with your email, saved password and a current code from your authenticator. You can close this window.',
      true,
    )
    return
  }
  stage = 'checking the code before the setup expired'
  throw Error('Setup expired')
}
main().catch(() => {
  console.error('Owner setup stopped while ' + stage + '. No credential values are logged.')
  if (mode === '--enroll')
    notify(
      'Setup stopped while ' + stage + '. Keep your saved details until the configuration is checked.',
      false,
    )
  process.exitCode = 1
})
