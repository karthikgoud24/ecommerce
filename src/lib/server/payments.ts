import type { RequestEvent } from '@sveltejs/kit'
import { json } from '@sveltejs/kit'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { admin, rate } from './auth'
import { database, hash, live, origin } from './db'
import { config, log, provider, providerId, reconcile, recordRefund, signed, type Sale } from './gateway'

const reference = z.string().regex(/^K\d{1,19}$/)
async function transaction<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await (await database()).connect()
  try {
    await c.query('begin')
    await c.query("set local lock_timeout='4s';set local idle_in_transaction_session_timeout='18s'")
    const result = await fn(c)
    await c.query('commit')
    return result
  } catch (e) {
    await c.query('rollback').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}
async function lock(c: PoolClient, ref: string, customer?: string) {
  const o: Sale = (
    await c.query(
      `select * from market.orders o where ref=$1 and snapshot->>'payment'='razorpay'
 and ($2::text is null or exists(select 1 from market.sessions s where s.hash=$2 and s.customer=o.customer and s.expires>now())) for update`,
      [ref, customer ?? null],
    )
  ).rows[0]
  if (!o || (o.gateway_mode && o.gateway_mode !== config?.mode)) throw Error('DENIED')
  if (!o.paid && o.status === 'placed' && o.hold_until.getTime() <= Date.now()) {
    await c.query(
      "select market.mutate(null,jsonb_build_object('ref',$1::text,'key',gen_random_uuid(),'status','cancelled','reason','Payment window expired'))",
      [ref],
    )
    o.status = 'cancelled'
  }
  return o
}
async function refund(ref: string, body: unknown) {
  const p = z
    .object({ key: z.uuid(), amount: z.int().positive(), reason: z.string().trim().min(3).max(180) })
    .parse(body)
  const capture = await transaction(async (c) => {
    const o = await lock(c, ref)
    const previous = (await c.query('select * from market.gateway_returns where id=$1', [p.key])).rows[0]
    if (previous) {
      if (previous.sale !== o.id || p.amount !== previous.amount || p.reason !== previous.reason)
        throw Error('KEY')
      return null
    }
    if (!o.capture_id || p.amount > o.paid - o.refunded) throw Error('PAYMENT')
    await c.query(
      "insert into market.gateway_returns(id,sale,amount,reason,state) values($1,$2,$3,$4,'initiated')",
      [p.key, o.id, p.amount, p.reason],
    )
    await c.query("update market.orders set payment_state='refund initiated' where id=$1", [o.id])
    await log(c, o, 'refund initiated', p.key)
    return o.capture_id
  })
  // Commit the intent before sending. A timeout is ambiguous: do not resubmit it.
  if (capture) {
    const r = await provider().payments.refund(capture, {
      amount: p.amount,
      receipt: p.key,
      speed: 'normal',
    })
    if (r.receipt !== p.key) throw Error('PAYMENT')
    await transaction(async (c) => recordRefund(c, await lock(c, ref), r))
  }
  return true
}
export async function paymentAction(e: RequestEvent, path: string, p: unknown) {
  const owner = path.startsWith('admin/')
  if (owner) await admin(e, path === 'admin/payments/refund')
  const key = e.cookies.get('customer')
  if (!owner && !key) throw Error('AUTH')
  await rate(e, 'payments', 40)
  if (path === 'admin/payments/history') {
    const { offset } = z.object({ offset: z.int().min(0).max(1000000) }).parse(p)
    return (
      await (
        await database()
      ).query(
        `select o.ref,o.created,o.snapshot->>'name' as name,o.snapshot->>'phone' as phone,
 o.snapshot->>'payment' as method,o.status,o.paid,o.total,o.refunded,o.gateway_id,o.capture_id,o.payment_state,o.gateway_method,o.payment_error,
 (select json_agg(r order by created desc) from market.gateway_returns r where sale=o.id) as returns,
 (select json_agg(l order by created desc) from market.gateway_log l where sale=o.id) as logs,
 (select json_agg(e order by created desc) from (select created,status as kind,reason as provider_id from market.events where sale=o.id and status in ('payment','refund')) e) as ledger
 from market.orders o order by created desc,id limit 200 offset $1`,
        [offset],
      )
    ).rows
  }
  if (!config) throw Error('PAYMENT')
  const { ref } = z.object({ ref: reference }).parse(p)
  if (path === 'admin/payments/refund') return refund(ref, p)
  return transaction(async (c) => {
    const o = await lock(c, ref, owner ? undefined : await hash(key!))
    if (path === 'payments/create-order') {
      if (o.status !== 'placed' || o.paid || o.hold_until.getTime() <= Date.now()) throw Error('STAGE')
      if (o.gateway_id) {
        await reconcile(c, o)
        const current = (
          await c.query('select paid,payment_state from market.orders where id=$1', [o.id])
        ).rows[0]
        if (current.paid || current.payment_state === 'authorized') return { refresh: true }
      } else {
        const order = await provider().orders.create({
          amount: o.total,
          currency: 'INR',
          receipt: o.id,
          partial_payment: false,
        })
        if (Number(order.amount) !== o.total || order.currency !== 'INR' || order.receipt !== o.id)
          throw Error('PAYMENT')
        o.gateway_id = providerId.parse(order.id)
        await c.query(
          "update market.orders set gateway_id=$2,gateway_mode=$3,payment_state='processing' where id=$1",
          [o.id, o.gateway_id, config!.mode],
        )
        await log(c, o, 'processing', o.gateway_id)
      }
      return {
        key: config!.key,
        order_id: o.gateway_id,
        amount: o.total,
        currency: 'INR',
        timeout: Math.max(1, Math.floor((o.hold_until.getTime() - Date.now()) / 1000)),
      }
    }
    if (path === 'payments/verify') {
      const input = z
        .object({
          razorpay_order_id: providerId,
          razorpay_payment_id: providerId,
          razorpay_signature: z.string(),
        })
        .parse(p)
      if (
        !o.gateway_id ||
        input.razorpay_order_id !== o.gateway_id ||
        !signed(o.gateway_id + '|' + input.razorpay_payment_id, input.razorpay_signature, config!.secret)
      )
        throw Error('DENIED')
      await reconcile(c, o, input.razorpay_payment_id)
    } else if (['payments/status', 'admin/payments/reconcile'].includes(path)) {
      await reconcile(c, o)
      if (owner) await log(c, o, 'owner reconciliation', o.capture_id)
    } else throw Error('DENIED')
    return (
      await c.query('select payment_state,paid,refunded,status from market.orders where id=$1', [o.id])
    ).rows[0]
  })
}
export async function webhook(e: RequestEvent) {
  if (
    !config ||
    (!import.meta.env.DEV && (!origin() || e.url.origin !== origin())) ||
    (config.mode === 'live' && !live())
  )
    return new Response(null, { status: 403 })
  const req = e.request
  const size = Number(req.headers.get('content-length'))
  if (size > 256000) return new Response(null, { status: 413 })
  const reader = req.body?.getReader()
  if (!reader) return new Response(null, { status: 400 })
  const chunks: Uint8Array[] = []
  let bytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > 256000) {
      await reader.cancel()
      return new Response(null, { status: 413 })
    }
    chunks.push(value)
  }
  const raw = Buffer.concat(chunks)
  if (!signed(raw, req.headers.get('x-razorpay-signature') || '', config.webhook))
    return new Response(null, { status: 401 })
  const body = JSON.parse(raw.toString('utf8'))
  const kind = body.event
  if (
    ![
      'payment.authorized',
      'payment.captured',
      'payment.failed',
      'order.paid',
      'refund.created',
      'refund.processed',
      'refund.failed',
    ].includes(kind)
  )
    return json({ ignored: true })
  const id =
    'webhook:' +
    (req.headers.get('x-razorpay-event-id')?.slice(0, 150) || (await hash(raw.toString('utf8'))))
  const refund = body.payload.refund?.entity
  let payment = body.payload.payment?.entity
  if (refund && !payment) payment = await provider().payments.fetch(providerId.parse(refund.payment_id))
  const gateway = providerId.parse(payment?.order_id || body.payload.order?.entity.id)
  await transaction(async (c) => {
    const ref = (await c.query('select ref from market.orders where gateway_id=$1', [gateway])).rows[0]
      ?.ref
    if (!ref) return
    const o = await lock(c, ref)
    if (!(await log(c, o, kind, refund?.id || payment?.id || gateway, id))) return
    await reconcile(
      c,
      o,
      payment ? providerId.parse(payment.id) : undefined,
      refund ? providerId.parse(refund.id) : undefined,
    )
  })
  return json({ ok: true })
}
