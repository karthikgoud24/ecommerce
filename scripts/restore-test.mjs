import { config, pool } from './cluster.mjs'
import { backup, restore } from './backup.mjs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import pg from 'pg'
const root = pool(),
  db = await root.connect()
const name = 'restore_' + randomUUID().replaceAll('-', ''),
  file = '.local/' + name + '.gz'
const target = new pg.Client({ ...config(), database: name })
await db.query('create database ' + name)
try {
  await target.connect()
  await backup(db, file)
  await restore(target, file)
  const sql =
    'select (select count(*) from market.products) products,(select count(*) from market.orders) orders,(select sum(total) from market.orders) total,(select sum(available) from market.batches) stock,(select count(*) from market.events) events'
  assert.deepEqual((await db.query(sql)).rows, (await target.query(sql)).rows)
  assert.equal(
    (await target.query("select public.market_api('catalogue')->'shop'->'enabled' enabled")).rows[0]
      .enabled,
    false,
  )
  await assert.rejects(restore(target, file), /empty/)
  console.log('Verified fresh restore, totals, stock, history and closed state')
} finally {
  await target.end()
  await db.query('drop database ' + name)
  db.release()
  await root.end()
  if (fs.existsSync(file)) fs.unlinkSync(file)
}
