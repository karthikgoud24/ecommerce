import { config, migrate, dir } from './cluster.mjs'
import pg from 'pg'
import { seed } from './seed.mjs'
import fs from 'node:fs'
import { createServer } from 'vite'
if (
  process.env.DATABASE_URL ||
  process.env.AMPLIFY_BACKEND_URL ||
  process.env.AMPLIFY_BACKEND_BRANCH_ARN ||
  process.env.SHORE_E2E !== 'yes'
)
  throw Error('Browser tests only use the local fixture')
const admin = new pg.Client({ ...config(), database: 'postgres' })
await admin.connect()
if (!(await admin.query("select 1 from pg_database where datname='shore_e2e'")).rowCount)
  await admin.query('create database shore_e2e')
await admin.end()
const client = new pg.Client(config())
await client.connect()
if ((await client.query('select current_database() db')).rows[0].db !== 'shore_e2e')
  throw Error('Unsafe database')
await client.query(
  'drop function if exists public.market_api(text,jsonb,text),public.take_login(text);drop schema if exists market cascade; drop table if exists public.shore_versions',
)
await migrate(client)
await seed(client)
await client.query('insert into market.owners(id) values($1)', [
  JSON.parse(fs.readFileSync(dir + '/owner.json', 'utf8')).id,
])
await client.end()
const server = await createServer({ server: { port: 5174, strictPort: true, host: '127.0.0.1' } })
await server.listen()
