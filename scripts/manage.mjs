import pg from 'pg'
import { migrate } from './cluster.mjs'
import { backup, restore, photos } from './backup.mjs'

import fs from 'node:fs'
const env = process.env,
  op = process.argv[2],
  file = process.argv[3]
function requireKeys(...keys) {
  for (const key of keys) if (!env[key]) throw Error('Missing ' + key)
}
async function main() {
  if (op === 'preflight') {
    requireKeys(
      'STAGE',
      'SHOP_ORIGIN',
      'SUPABASE_URL',
      'SERVICE_KEY',
      'AUTH_KEY',
      'OWNER_ID',
      'MSG91_KEY',
      'MSG91_WIDGET',
      'SMS_CHANNEL',
      'WHATSAPP_CHANNEL',
      'TURNSTILE_SITE',
      'TURNSTILE_SECRET',
      'OTP_VERIFIED',
      'LAUNCH_REVIEWED',
    )
    if (
      env.STAGE !== 'production' ||
      env.OTP_VERIFIED !== 'yes' ||
      env.LAUNCH_REVIEWED !== 'yes' ||
      !/^https:\/\/[a-z0-9.-]+$/.test(env.SHOP_ORIGIN) ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL) ||
      !/^[-0-9a-f]{36}$/.test(env.OWNER_ID)
    )
      throw Error('Check launch flags, origins and owner ID')
  }
  if (op === 'backup' || op === 'photos') fs.mkdirSync('backups', { recursive: true, mode: 0o700 })
  if (['restore', 'restore-photos'].includes(op) && (env.STAGE !== 'restore' || !file))
    throw Error('Use an isolated STAGE=restore project')
  if (op === 'photos' || op === 'restore-photos')
    return photos(file || 'backups/photos-' + Date.now(), op === 'restore-photos')
  requireKeys('DATABASE_URL')
  const u = new URL(env.DATABASE_URL)
  if (
    !['127.0.0.1', 'localhost'].includes(u.hostname) &&
    !['verify-full', 'verify-ca'].includes(u.searchParams.get('sslmode'))
  )
    throw Error('Remote database requires verified TLS')
  const db = new pg.Client({ connectionString: env.DATABASE_URL })
  await db.connect()
  try {
    if (op === 'migrate') return await migrate(db)
    if (op === 'backup') return await backup(db, file || 'backups/store-' + Date.now() + '.json.gz')
    if (op === 'restore') return await restore(db, file)
    if (op === 'preflight') {
      const result = (
        await db.query(
          'select market.catalogue(true) as data,exists(select from market.owners where active and id=$1 and enroll_until is null) as owner',
          [env.OWNER_ID],
        )
      ).rows[0]
      const { shop, products, zones } = result.data
      if (
        !result.owner ||
        !shop.verified ||
        !shop.phone ||
        !shop.location ||
        !shop.policy ||
        !shop.policyTe ||
        !shop.hours ||
        !shop.payments.length ||
        !products.some(
          (p) => p.state === 'published' && !p.sold && p.stock > 0 && p.photos.length && p.packs.length,
        ) ||
        !zones.some((z) => z.slots.length)
      )
        throw Error('Preflight blocked. Review owner, settings, stock and zones')
      console.log('Read-only launch checks passed. Ordering enabled:', shop.enabled)
      return
    }
    if (op !== 'owner') throw Error('Unknown command')
    requireKeys('SUPABASE_URL', 'SERVICE_KEY', 'OWNER_EMAIL')
    if ((await db.query('select 1 from market.owners where active')).rowCount)
      throw Error('An active owner exists')
    if (!process.stdin.isTTY || !env.SUPABASE_URL.startsWith('https://'))
      throw Error('Use an interactive terminal and HTTPS')
    const pass = await new Promise((resolve, reject) => {
      process.stdout.write('New unique password (hidden, 16+ characters) ')
      process.stdin.setRawMode(true)
      process.stdin.resume()
      let s = ''
      function key(bytes) {
        for (const ch of bytes.toString()) {
          if (ch === '\u0003') process.exit(130)
          if (ch === '\r' || ch === '\n') {
            process.stdin.setRawMode(false)
            process.stdin.off('data', key)
            process.stdin.pause()
            console.log()
            if (s.length < 16) reject(Error('Password too short'))
            else resolve(s)
            return
          }
          if (ch === '\u007f' || ch === '\b') s = s.slice(0, -1)
          else s += ch
        }
      }
      process.stdin.on('data', key)
    })
    const key = env.SERVICE_KEY
    const res = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users', {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('ey') ? { authorization: 'Bearer ' + key } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: env.OWNER_EMAIL, password: pass, email_confirm: true }),
    })
    if (!res.ok) throw Error('Supabase owner creation failed ' + res.status)
    const { id } = await res.json()
    await db.query("insert into market.owners(id,enroll_until) values($1,now()+interval '30 minutes')", [
      id,
    ])
    console.log('Set OWNER_ID in Worker secrets and complete enrolment within 30 minutes.', id)
  } finally {
    await db.end()
  }
}
main().catch((e) => {
  console.error(
    e.code ||
      ([
        'Missing',
        'Check',
        'Use',
        'Remote',
        'An active',
        'Supabase',
        'Password',
        'Restore',
        'Preflight',
      ].some((s) => e.message.startsWith(s))
        ? e.message
        : 'Operation failed. Check environment and provider access.'),
  )
  process.exitCode = 1
})
