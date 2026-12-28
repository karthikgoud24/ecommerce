// Private owner management. No public registration route or secrets on the command line.
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { TOTP, Secret } from 'otpauth'
import QRCode from 'qrcode'
import pg from 'pg'
import { z } from 'zod'
import { enrollDialog, notify, passwordDialog } from './owner-dialog.mjs'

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
  const versions = JSON.parse(wrangler(['versions', 'list', '--json']))
  const latest = versions.sort((a, b) => b.number - a.number)[0]
  if (!latest?.id || latest.id !== active[0].version_id) {
    console.error(
      'The latest Worker version is not fully deployed. Resolve the rollout before enrollment.',
    )
    throw Error('Pending Worker version')
  }
  const { resources } = JSON.parse(wrangler(['versions', 'view', active[0].version_id, '--json']))
  const bindings = new Map(resources.bindings.map((b) => [b.name, b]))
  if (
    bindings.get('SHOP_ORIGIN')?.text !== origin ||
    bindings.get('STAGE')?.text !== 'cloudflare' ||
    bindings.get('CF_DATABASE_URL')?.type !== 'secret_text'
  )
    throw Error('Unexpected Worker')
  return { bindings, version: active[0].version_id }
}
function emptyWorker() {
  const { bindings: current } = activeBindings()
  if (names.some((k) => current.has(k))) throw Error('Owner already configured')
  return current
}

// Keep the same in-memory enrollment through a network interruption. Only
// publish to the signed-in account's existing shop. Never log HTTP bodies.
async function cloudRequest(path, token, secrets) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
    method: secrets ? 'PATCH' : 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': secrets ? 'application/merge-patch+json' : 'application/json',
    },
    redirect: 'error',
    body: secrets ? JSON.stringify({ secrets }) : undefined,
    signal: AbortSignal.timeout(20000),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success) {
    const code = data?.errors?.[0]?.code
    console.error(
      'Cloudflare HTTP',
      response.status,
      'API code',
      Number.isInteger(code) ? code : 'unknown',
    )
    throw Error('Cloudflare request failed')
  }
  return data.result
}
async function shopClient() {
  const token = run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'auth', 'token'])
  const accounts = await cloudRequest('/accounts', token)
  if (accounts.length !== 1 || !/^[a-f0-9]{32}$/.test(accounts[0].id)) throw Error('Ambiguous account')
  const path = '/accounts/' + accounts[0].id + '/workers/scripts/ecommerce'
  async function bindings() {
    const settings = await cloudRequest(path + '/settings', token)
    const all = new Map(settings.bindings.map((b) => [b.name, b]))
    if (all.get('SHOP_ORIGIN')?.text !== origin || all.get('STAGE')?.text !== 'cloudflare')
      throw Error('Unexpected Worker')
    return all
  }
  return { bindings, publish: (secrets) => cloudRequest(path + '/secrets-bulk', token, secrets) }
}
async function verifyPassword(email, password) {
  const response = await fetch(origin + '/api/admin/password', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(15000),
  })
  if (response.ok && (await response.json()).data?.secret === '') return true
  console.error('Owner password check HTTP', response.status)
  return false
}
async function publishOwner(client, values, password) {
  const secrets = Object.fromEntries(
    names.map((name) => [name, { name, type: 'secret_text', text: values[name] }]),
  )
  let attempted = false
  for (let n = 0; n < 4; n++) {
    if (n) await delay(2500 * n)
    let live
    try {
      live = await client.bindings()
    } catch {
      continue
    }
    if (names.some((k) => live.has(k))) {
      if (!attempted || !names.every((k) => live.get(k)?.type === 'secret_text'))
        throw Error('Unexpected existing credentials')
      // A lost response could mean the update succeeded. Never overwrite.
      try {
        if (await verifyPassword(values.CF_OWNER_EMAIL, password)) return live
      } catch {
        console.error('Waiting for the new owner configuration.')
      }
      continue
    }
    if (n === 3) break
    attempted = true
    try {
      await client.publish(secrets)
    } catch (e) {
      const kind = e.cause?.code
      console.error(
        'Checking the deployment after a failed publish.',
        /^[A-Z_]{1,40}$/.test(kind || '') ? kind : e.name,
      )
    }
  }
  throw Error('Unable to verify owner secrets')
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
  const active = emptyWorker()
  const bindings = await (await shopClient()).bindings()
  if (names.some((k) => bindings.has(k))) throw Error('Owner already configured')
  if (!preserved(active, bindings)) throw Error('Unexpected Worker settings')
  const db = await connect()
  try {
    await emptyDatabase(db)
  } finally {
    await db.end()
  }
  console.log('Verified the Cloudflare storefront and empty owner table.')
}
function preserved(before, after) {
  return [...before].every(([k, v]) => after.get(k)?.type === v.type && after.get(k)?.text === v.text)
}
async function activate(values, password) {
  stage = 'rechecking that no owner is configured'
  const before = emptyWorker()
  const client = await shopClient()
  const db = await connect()
  try {
    await db.query('begin')
    await db.query('set local lock_timeout = 4000')
    await db.query('lock table market.owners in share row exclusive mode')
    await emptyDatabase(db)
    await db.query('insert into market.owners(id) values($1)', [values.OWNER_ID])
    stage = 'publishing owner secrets to Cloudflare'
    const after = await publishOwner(client, values, password)
    stage = 'confirming all Cloudflare bindings'
    if (!names.every((k) => after.get(k)?.type === 'secret_text') || !preserved(before, after))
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
async function existingOwner() {
  const { bindings, version } = activeBindings()
  if (!names.every((name) => bindings.get(name)?.type === 'secret_text'))
    throw Error('Incomplete owner settings')
  const client = await shopClient()
  if (!preserved(bindings, await client.bindings())) throw Error('Worker settings changed')
  const db = await connect()
  try {
    const { rows } = await db.query(
      "select doc->>'name' as shop, (select count(*) = 1 and bool_and(active) from market.owners) as ready from market.settings",
    )
    if (rows.length !== 1 || rows[0].shop !== 'Karimnagar Fish Shop' || !rows[0].ready)
      throw Error('Expected a single active owner')
  } finally {
    await db.end()
  }
  return { client, bindings, version }
}

async function updateLogin() {
  stage = 'checking the active shop and owner'
  const initial = await existingOwner()
  stage = 'confirming the change on this computer'
  const password = randomBytes(24).toString('base64url')
  console.log('Waiting for your confirmation in the private password window.')
  const email = passwordDialog(password).trim().toLowerCase()
  if (!email) {
    console.log('Cancelled. No changes made.')
    return
  }
  z.string().email().max(254).parse(email)
  stage = 'rechecking the live owner and deployment'
  const current = await existingOwner()
  if (current.version !== initial.version) throw Error('Worker changed during confirmation')
  stage = 'saving the email and password hash'
  // Explicitly limit the change to the two login fields. Never resend or replace MFA.
  const digest = createHash('sha256').update(password).digest('hex')
  try {
    await current.client.publish({
      CF_OWNER_EMAIL: { name: 'CF_OWNER_EMAIL', type: 'secret_text', text: email },
      CF_OWNER_PASSWORD_SHA256: {
        name: 'CF_OWNER_PASSWORD_SHA256',
        type: 'secret_text',
        text: digest,
      },
    })
  } catch {
    console.error('Could not confirm the write. Checking the live shop without repeating the update.')
  }
  stage = 'verifying the new login'
  for (const wait of [3000, 5000, 9000]) {
    await delay(wait)
    if (!preserved(current.bindings, await current.client.bindings()))
      throw Error('Worker settings changed')
    if (await verifyPassword(email, password).catch(() => false)) {
      console.log('Live owner email and password verified. Authenticator and owner ID unchanged.')
      notify(
        'Your new sign-in was verified. Use your saved password and the current code from your existing Shop owner entry at the admin login page.',
        true,
      )
      return
    }
  }
  throw Error('Unable to verify the new login')
}
const mode = process.argv[2]
async function main() {
  if (process.platform === 'win32' && mode === '--update-login') return updateLogin()
  if (process.platform !== 'win32' || !['--check', '--enroll', '--test-dialog'].includes(mode))
    throw Error('Choose setup mode')
  if (mode !== '--test-dialog') await check()
  if (mode === '--check') return
  stage = 'preparing the private enrollment window'
  const password = randomBytes(24).toString('base64url')
  const label = 'Shop owner ' + randomBytes(2).toString('hex').toUpperCase()
  const totp = new TOTP({
    issuer: 'Karimnagar Fish Shop',
    label,
    secret: new Secret({ size: 20 }),
    digits: 6,
    period: 30,
  })
  const qr = await QRCode.toDataURL(totp.toString(), { width: 280, margin: 4 })
  const props = {
    password,
    qr: qr.split(',')[1],
    email: '',
    notice: 'Use the new entry named ' + label + ' on your phone.',
  }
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
    await activate(
      {
        OWNER_ID: randomUUID(),
        CF_OWNER_EMAIL: props.email,
        CF_OWNER_PASSWORD_SHA256: createHash('sha256').update(password).digest('hex'),
        OWNER_TOTP_SECRET: totp.secret.base32,
      },
      password,
    )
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
  if (mode === '--enroll' || mode === '--update-login')
    notify(
      'Setup stopped while ' + stage + '. Keep your saved details until the configuration is checked.',
      false,
    )
  process.exitCode = 1
})
