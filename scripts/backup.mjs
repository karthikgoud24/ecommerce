import { gzipSync, gunzipSync } from 'node:zlib'
import fs from 'node:fs'
import { join } from 'node:path'
import { migrate } from './cluster.mjs'
const tables =
  'settings owners customers addresses categories products redirects translations photos variants batches carts merges favourites zones slots coupons orders order_items allocations ledger redemptions events payments refunds reviews tickets audit'.split(
    ' ',
  )
const versions = async (db) =>
  (await db.query('select version from public.shore_versions order by version')).rows
export async function backup(db, file) {
  const data = {}
  await db.query('begin isolation level repeatable read read only')
  try {
    for (const t of tables)
      data[t] = (
        await db.query('select to_jsonb(row_data) as data from market.' + t + ' row_data')
      ).rows.map((r) => r.data)
    data.versions = await versions(db)
    data.refs = (await db.query('select last_value from market.refs')).rows[0].last_value
    fs.writeFileSync(file, gzipSync(JSON.stringify(data)), { mode: 0o600, flag: 'wx' })
  } finally {
    await db.query('rollback')
  }
}
export async function restore(db, file) {
  if ((await db.query("select to_regnamespace('market') as n")).rows[0].n)
    throw Error('Restore requires an empty target')
  const data = JSON.parse(gunzipSync(fs.readFileSync(file)))
  await migrate(db)
  if (JSON.stringify(await versions(db)) !== JSON.stringify(data.versions))
    throw Error('Use the matching migration revision')
  await db.query('begin')
  try {
    await db.query('delete from market.settings')
    for (const t of tables) {
      const cols = (
        await db.query(
          "select string_agg(quote_ident(column_name),',') fields from information_schema.columns where table_schema='market' and table_name=$1 and is_generated='NEVER'",
          [t],
        )
      ).rows[0].fields
      await db.query(
        'insert into market.' +
          t +
          ' (' +
          cols +
          ') overriding system value select ' +
          cols +
          ' from jsonb_populate_recordset(null::market.' +
          t +
          ',$1)',
        [JSON.stringify(data[t])],
      )
    }
    for (const t of ['ledger', 'audit'])
      await db.query(
        "select setval(pg_get_serial_sequence('market." +
          t +
          "','id'),coalesce(max(id),1)) from market." +
          t,
      )
    await db.query("select setval('market.refs',$1)", [data.refs])
    await db.query(
      'update market.settings set doc=doc||\'{"enabled":false}\';update market.owners set active=false,enroll_until=null',
    )
    await db.query('commit')
  } catch (e) {
    await db.query('rollback')
    throw e
  }
}
export async function photos(folder, put = false) {
  const { SUPABASE_URL, SERVICE_KEY } = process.env
  if (!SUPABASE_URL?.startsWith('https://') || !SERVICE_KEY) throw Error('Storage config missing')
  const base = SUPABASE_URL + '/storage/v1/object/'
  const headers = {
    apikey: SERVICE_KEY,
    ...(SERVICE_KEY.startsWith('ey') ? { authorization: 'Bearer ' + SERVICE_KEY } : {}),
  }
  const request = async (path, body, ctype) => {
    const r = await fetch(base + path, {
      headers: { ...headers, 'Content-Type': ctype || 'application/json' },
      method: body ? 'POST' : 'GET',
      body,
    })
    if (!r.ok) throw Error('Storage request failed ' + r.status)
    return r
  }
  if (put) {
    for (const file of fs.readdirSync(folder).filter((f) => /^[a-f0-9-]{36}\.webp$/.test(f)))
      await request('catalogue/' + file, fs.readFileSync(join(folder, file)), 'image/webp')
    return
  }
  fs.mkdirSync(folder, { mode: 0o700 })
  for (let offset = 0; ; offset += 100) {
    const list = await (
      await request(
        'list/catalogue',
        JSON.stringify({ prefix: '', limit: 100, offset, sortBy: { column: 'name', order: 'asc' } }),
      )
    ).json()
    for (const f of list) {
      if (!/^[a-f0-9-]{36}\.webp$/.test(f.name)) throw Error('Unexpected storage path')
      const r = await request('catalogue/' + f.name)
      fs.writeFileSync(join(folder, f.name), Buffer.from(await r.arrayBuffer()), {
        mode: 0o600,
        flag: 'wx',
      })
    }
    if (list.length < 100) break
  }
}
