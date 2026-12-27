import pg from 'pg'
import { backup, restore } from './backup.mjs'

import fs from 'node:fs'
const env = process.env,
  op = process.argv[2],
  file = process.argv[3]
function requireKeys(...keys) {
  for (const key of keys) if (!env[key]) throw Error('Missing ' + key)
}
async function main() {
  if (op === 'backup') fs.mkdirSync('backups', { recursive: true, mode: 0o700 })
  else if (op !== 'restore' || env.STAGE !== 'restore' || !file)
    throw Error('Use an isolated STAGE=restore project')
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
    if (op === 'backup') return await backup(db, file || 'backups/store-' + Date.now() + '.json.gz')
    return await restore(db, file)
  } finally {
    await db.end()
  }
}
main().catch((e) => {
  console.error(
    e.code ||
      (['Missing', 'Check', 'Use', 'Remote', 'An active', 'Password', 'Restore', 'Preflight'].some((s) =>
        e.message.startsWith(s),
      )
        ? e.message
        : 'Operation failed. Check environment and provider access.'),
  )
  process.exitCode = 1
})
