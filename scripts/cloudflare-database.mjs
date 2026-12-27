// Run only against the new, empty Neon project. Never use the production database here.
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { migrate } from './cluster.mjs'

async function setup() {
  const url = new URL(process.env.CF_MIGRATION_URL)
  const pooled = new URL(process.env.CF_POOL_URL)
  if (
    !url.hostname.endsWith('.neon.tech') ||
    url.pathname !== '/neondb' ||
    url.hostname !== pooled.hostname.replace('-pooler.', '.') ||
    pooled.pathname !== url.pathname ||
    url.protocol !== 'postgresql:' ||
    pooled.protocol !== url.protocol
  )
    throw Error('Invalid isolated project')
  url.search = ''
  const db = new pg.Client({
    connectionString: url.href,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 12000,
  })
  await db.connect()
  try {
    const existing = await db.query(
      "select 1 from pg_tables where schemaname in ('market','public') union all select 1 from pg_roles where rolname='cf_shop_runtime'",
    )
    if (existing.rowCount) throw Error('Target already initialized')
    await migrate(db)
    console.log('Applied schema to empty project')
    const password = randomBytes(32).toString('hex')
    pooled.search = ''
    pooled.username = 'cf_shop_runtime'
    pooled.password = password
    await db.query('begin')
    try {
      await db.query(
        "create role cf_shop_runtime login password '" +
          password +
          "' nosuperuser nocreatedb nocreaterole noinherit",
      )
      await db.query(`
grant usage on schema market to cf_shop_runtime;
grant select,insert,update,delete on all tables in schema market to cf_shop_runtime;
grant usage,select on all sequences in schema market to cf_shop_runtime;
grant execute on all functions in schema market to cf_shop_runtime;
grant execute on function public.market_api(text,jsonb,text), public.take_login(text) to cf_shop_runtime;
do $$ declare rel record; begin
for rel in select tablename from pg_tables where schemaname='market' loop
execute format('create policy cf_runtime on market.%I for all to cf_shop_runtime using (true) with check (true)',rel.tablename);
end loop;
end $$;
`)
      writeFileSync('.local/cf-secrets.json', JSON.stringify({ CF_DATABASE_URL: pooled.href }), {
        flag: 'wx',
        mode: 0o600,
      })
      await db.query('commit')
    } catch (err) {
      await db.query('rollback')
      throw err
    }
  } finally {
    await db.end()
  }
  const runtime = new pg.Client({
    connectionString: pooled.href,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 12000,
  })
  try {
    await runtime.connect()
    await runtime.query('select market.expire_reservations()')
    const { rows } = await runtime.query("select public.market_api('catalogue') as menu")
    if (rows[0].menu.shop.enabled || rows[0].menu.products.length)
      throw Error('Unexpected database contents')
    console.log('Restricted runtime login and empty, closed catalogue verified')
  } finally {
    await runtime.end()
  }
}
setup().catch((e) => {
  console.error('Provisioning failed', e.code || e.name)
  process.exitCode = 1
})
