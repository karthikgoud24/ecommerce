import { gzipSync, gunzipSync } from 'node:zlib'
import fs from 'node:fs'
import { migrate } from './cluster.mjs'
const tables =
  'settings images owners customers addresses categories products redirects photos variants batches carts merges favourites zones slots coupons orders order_items allocations ledger redemptions events payments refunds gateway_returns gateway_log reviews tickets audit'.split(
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
