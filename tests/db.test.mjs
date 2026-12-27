import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
import pg from 'pg'
import { config, migrate, pool } from '../scripts/cluster.mjs'
import { seed } from '../scripts/seed.mjs'
const root = pool(),
  database = 'checks_' + uuid().replaceAll('-', ''),
  db = new pg.Pool({ ...config(), database })
const sql = async (q, args = []) => (await db.query(q, args)).rows
const call = async (op, p = {}, token = '') =>
  (await sql('select public.market_api($1,$2,$3) res', [op, p, token]))[0].res
let fish,
  z,
  pack,
  items,
  users = []
const input = (i = 0) => ({
  name: 'Test',
  key: uuid(),
  phone: '9000000000',
  zone: z.id,
  slot: z.slots[0],
  payment: 'cash',
  coupon: 'CATCH20',
  notes: '',
  items,
  address: users[i].address,
})
const quote = async (p, i = 0) => ({ ...p, quote: (await call('quote', p, users[i].hash)).quote })
const mutate = (ref, status, extra = {}) =>
  sql('select market.mutate(null,$1)', [
    { ref, key: uuid(), status, reason: 'test', method: 'cash', ...extra },
  ])
before(async () => {
  await root.query('create database ' + database)
  const client = await db.connect()
  await migrate(client)
  await seed(client)
  client.release()
  const d = await call('catalogue')
  fish = d.products[0]
  pack = fish.packs.find((x) => x.cut === 'curry' && x.weight === 500)
  items = { [pack.id]: 2 }
  z = d.zones[0]
  for (let i = 0; i < 2; i++) {
    const hash = uuid(),
      phone = '900000000' + i,
      req = uuid()
    await call('begin', { phone, ip: 'test', hash, channel: 'whatsapp' })
    await call('sent', { hash, req })
    await call('attempt', {}, hash)
    await call('consume', { hash, phone, req }, hash)
    const address = (
      await call(
        'address',
        { pin: z.pin, locality: z.name, city: 'Karimnagar', state: 'Telangana', primary: true },
        hash,
      )
    ).addresses[0].id
    users.push({ hash, phone, req, address })
  }
})
after(async () => {
  await db.end()
  await root.query('drop database ' + database)
  await root.end()
})
test('verified identity, one-use challenge, expiry, resend bound and cross-account denial', async () => {
  const u = users[0]
  await assert.rejects(call('consume', u, u.hash), /EXPIRED/)
  await assert.rejects(call('begin', u, u.hash), /RATE/)
  await assert.rejects(call('delete', { id: u.address }, users[1].hash), /DENIED/)
  await assert.rejects(call('quote', input(), users[1].hash), /ZONE/)
  await assert.rejects(call('dashboard', {}, u.hash), /DENIED/)
  const p = { hash: uuid(), phone: '9000000003', req: uuid(), ip: 'test' }
  await call('begin', p)
  await call('sent', p)
  for (let i = 0; i < 5; i++) await call('attempt', {}, p.hash)
  await assert.rejects(call('attempt', {}, p.hash), /EXPIRED/)
  await assert.rejects(call('consume', { ...p, phone: u.phone }, p.hash), /EXPIRED/)
  await sql('update market.challenges set expires=now()')
  await assert.rejects(call('consume', p, p.hash), /EXPIRED/)
})
test('merge once, exact ₹280, price snapshot, retry and cancellation replay', async () => {
  const token = users[0].hash,
    p = { id: uuid(), items, saved: {} }
  for (let i = 0; i < 2; i++) assert.deepEqual((await call('merge', p, token)).cart, items)
  const b = await call('quote', input(), token)
  assert.equal(b.items[0].name, fish.name)
  assert.equal('te' in b.items[0], false)
  assert.deepEqual(
    [b.subtotal, b.prep, b.discount, b.delivery, b.tax, b.total],
    [24000, 3000, 2000, 3000, 0, 28000],
  )
  const body = await quote(input()),
    ref = await call('place', body, token)
  assert.equal(await call('place', body, token), ref)
  assert.equal(await call('result', { key: body.key }, token), ref)
  await assert.rejects(call('place', { ...body, notes: 'different' }, token), /KEY/)
  await sql('update market.variants set price=price+10')
  assert.equal((await call('orders', { ref }, token))[0].snapshot.total, 28000)
  assert.equal((await call('orders', { ref }, users[1].hash)).length, 0)
  await assert.rejects(call('place', { ...body, key: uuid() }, token), /STALE/)
  await sql('update market.variants set price=price-10')
  const req = { ref, status: 'cancelled', key: uuid(), reason: 'test' }
  await call('cancel', req, token)
  await call('cancel', req, token)
  assert.equal((await sql('select sum(committed)::int n from market.batches'))[0].n, 0)
})
for (const mode of ['stock', 'capacity', 'coupon'])
  test('concurrent final ' + mode, async () => {
    await sql('update market.batches set qty=$1 where product=$2', [
      mode === 'stock' ? 1000 : 30000,
      fish.id,
    ])
    await sql("update market.zones set doc=doc||jsonb_build_object('capacity',$1::int)", [
      mode === 'capacity' ? 1 : 15,
    ])
    await sql("update market.coupons set doc=doc||jsonb_build_object('limit',$1::int)", [
      mode === 'coupon' ? 1 : 50,
    ])
    const a = await quote(input()),
      b = await quote(
        { ...input(1), items: { [fish.packs.find((v) => v.cut === 'fry' && v.weight === 1000).id]: 1 } },
        1,
      )
    const res = await Promise.allSettled([a, b].map((body, i) => call('place', body, users[i].hash)))
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1)
    assert.match(res.find((r) => r.status === 'rejected').reason.message, /STOCK|SLOT|COUPON/)
    const ref = res.find((r) => r.status === 'fulfilled').value
    await mutate(ref, 'rejected')
    assert.equal((await sql('select count(*)::int n from market.redemptions'))[0].n, 0)
    assert.equal((await sql('select sum(booked)::int n from market.slots'))[0].n, 0)
  })
test('commit to consume once, payment/refunds bounded, prepared loss', async () => {
  const ref = await call('place', await quote(input()), users[0].hash)
  await mutate(ref, 'accepted')
  await mutate(ref, 'preparing')
  await assert.rejects(mutate(ref, 'preparing'), /STAGE/)
  const payment = { key: uuid(), amount: 28000 }
  await mutate(ref, 'payment', payment)
  await mutate(ref, 'payment', payment)
  await mutate(ref, 'refund', { amount: 10000 })
  await assert.rejects(mutate(ref, 'refund', { amount: 18001 }), /PAYMENT/)
  await mutate(ref, 'refund', { amount: 18000 })
  await mutate(ref, 'cancelled')
  assert.deepEqual(
    (await sql('select committed,consumed from market.batches where product=$1', [fish.id]))[0],
    { committed: 0, consumed: 1000 },
  )
})
test('net basis consumes configured raw units and expired batches roll back', async () => {
  const catalog = await call('catalogue'),
    net = catalog.products[3],
    v = net.packs[0],
    z = catalog.zones.find((z) => z.pickup)
  const p = await quote({ ...input(), zone: z.id, slot: z.slots[0], items: { [v.id]: 1 }, coupon: '' })
  await call('place', p, users[0].hash)
  assert.equal(
    (await sql('select committed from market.batches where product=$1', [net.id]))[0].committed,
    1000,
  )
  await sql(
    "update market.batches set received=now()-interval '1 day',sell_by=now()-interval '1 minute'",
  )
  await assert.rejects(call('place', { ...p, key: uuid() }, users[0].hash), /STOCK/)
  assert.equal((await sql('select sum(booked)::int n from market.slots'))[0].n, 2)
  assert.equal(
    (
      await sql(
        'select count(*)::int n from market.orders o where not exists(select from market.allocations where sale=o.id)',
      )
    )[0].n,
    0,
  )
})

test('blackouts, cutoffs, suspended zones and GPS conflicts', async () => {
  const today = (await sql("select (now() at time zone 'Asia/Kolkata')::date::text d"))[0].d
  await sql(
    "update market.zones set doc=doc||jsonb_build_object('closed',jsonb_build_array($1::text))",
    [today],
  )
  const days = await call('catalogue')
  assert.equal(
    days.zones[0].slots.some((t) => new Date(+new Date(t) + 19800000).toISOString().startsWith(today)),
    false,
  )
  await sql("update market.zones set doc=doc||jsonb_build_object('paused',true)")
  assert.deepEqual((await call('catalogue')).zones[0].slots, [])
  await sql(
    "update market.zones set doc=doc||jsonb_build_object('paused',false,'closed','[]'::jsonb,'cutoff','00:00')",
  )
  assert.equal(
    (await call('catalogue')).zones[0].slots.some((t) =>
      new Date(+new Date(t) + 19800000).toISOString().startsWith(today),
    ),
    false,
  )
  await sql("update market.settings set doc=doc||jsonb_build_object('lat',18,'lng',79)")
  await sql("update market.zones set doc=doc||jsonb_build_object('radius',1000)")
  await sql("update market.addresses set doc=doc||jsonb_build_object('lat',17,'lng',79,'accuracy',25)")
  await assert.rejects(call('quote', input(), users[0].hash), /PIN/)
})
test('inactive owner, revoked ID and session expiry', async () => {
  const id = uuid(),
    hash = uuid()
  await sql('insert into market.owners(id) values($1)', [id])
  await call('issue', { id, hash })
  assert.equal((await call('check', {}, hash)).id, id)
  await sql('update market.owners set active=false')
  await assert.rejects(call('dashboard', {}, hash), /AUTH/)
  await sql('update market.owners set active=true')
  await call('revoke', {}, hash)
  await assert.rejects(call('dashboard', {}, hash), /AUTH/)
  await sql("update market.sessions set expires=now()-interval '1 minute'")
  await assert.rejects(call('orders', {}, users[0].hash), /AUTH/)
})
test('concurrent shop-wide OTP reservations allow only 30 per month', async () => {
  const reserve = (month) => call('rate', { bucket: 'sms-month:' + month, max: 30, seconds: 32 * 86400 })
  const reservations = await Promise.all(Array.from({ length: 38 }, () => reserve('2026-12')))
  assert.equal(reservations.filter(Boolean).length, 30)
  assert.equal(await reserve('2026-12'), false)
  assert.equal(await reserve('2027-01'), true)
})
