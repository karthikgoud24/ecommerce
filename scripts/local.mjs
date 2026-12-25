import { cluster, pool, migrate, dir } from './cluster.mjs'
import { randomBytes, randomUUID } from 'node:crypto'
import { Secret } from 'otpauth'
import fs from 'node:fs'
import { seed } from './seed.mjs'
const op = process.argv[2]
if (op === 'stop') {
  await cluster(true)
  process.exit()
}
if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL)
  throw Error('Local database only. Unset DATABASE_URL and NODE_ENV=production')
await cluster()
const db = pool(),
  client = await db.connect()
try {
  if (op === 'reset') {
    if (
      (await client.query('show data_directory')).rows[0].data_directory.replaceAll('\\', '/') !==
      (dir + '/pg').replaceAll('\\', '/')
    )
      throw Error('Unexpected cluster')
    await client.query(
      'drop function if exists public.market_api(text,jsonb,text),public.take_login(text);drop schema if exists market cascade;drop table if exists public.shore_versions',
    )
  }
  await migrate(client)
  if (!(await client.query('select 1 from market.owners')).rowCount) {
    const owner = {
      id: randomUUID(),
      email: 'owner@localhost.test',
      password: randomBytes(20).toString('hex'),
      secret: new Secret().base32,
    }
    fs.writeFileSync(dir + '/owner.json', JSON.stringify(owner), { mode: 0o600 })
    await client.query('insert into market.owners(id) values($1)', [owner.id])
    await seed(client)
  }
  console.log('Local database ready')
} finally {
  client.release()
  await db.end()
}
