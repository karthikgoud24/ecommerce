import { createHmac, timingSafeEqual } from 'node:crypto'
import type { PoolClient } from 'pg'
import Razorpay from 'razorpay'
import { z } from 'zod'

export function configuration(env = process.env, dev = import.meta.env.DEV) {
  const {
    RAZORPAY_KEY_ID: key,
    RAZORPAY_KEY_SECRET: secret,
    RAZORPAY_WEBHOOK_SECRET: webhook,
    RAZORPAY_MODE: mode,
  } = env
  if (
    (import.meta.env.MODE === 'cloudflare' && mode !== 'test') ||
    !key ||
    !secret ||
    !webhook ||
    webhook === secret ||
    !['live', 'test'].includes(mode || '') ||
    !key.startsWith('rzp_' + mode + '_') ||
    (mode === 'live' && (dev || env.STAGE !== 'production' || env.RAZORPAY_LIVE_APPROVED !== 'yes')) ||
    (mode === 'test' && env.STAGE === 'production')
  )
    return null
  return { key, secret, webhook, mode }
}
export const config = configuration()
export function provider() {
  if (!config) throw Error('PAYMENT')
  return new Razorpay({ key_id: config.key, key_secret: config.secret })
}
export function signed(payload: Buffer | string, signature: string, secret: string) {
  const mac = createHmac('sha256', secret).update(payload).digest()
  return /^[a-f0-9]{64}$/.test(signature) && timingSafeEqual(mac, Buffer.from(signature, 'hex'))
}
export const providerId = z.string().regex(/^(pay|order|rfnd)_[a-zA-Z0-9]{1,80}$/)
export const paymentSchema = z.object({
  id: providerId,
  order_id: providerId,
  currency: z.literal('INR'),
  amount: z.coerce.number().int().positive(),
  method: z.string().max(40),
  status: z.enum(['created', 'authorized', 'failed', 'captured', 'refunded']),
  captured: z.boolean(),
  error_code: z.string().nullish(),
  created_at: z.number(),
})
const refundSchema = z.object({
  id: providerId,
  payment_id: providerId,
  currency: z.literal('INR'),
  amount: z.coerce.number().int().positive(),
  status: z.enum(['pending', 'processed', 'failed']),
  receipt: z.string().nullish(),
})
export type Sale = {
  id: string
  ref: string
  total: number
  paid: number
  refunded: number
  gateway_id: string | null
  capture_id: string | null
  payment_state: string
  status: string
  gateway_mode: string | null
  hold_until: Date
}
export async function log(
  c: PoolClient,
  o: Sale,
  kind: string,
  providerId: string | null,
  id: string = crypto.randomUUID(),
) {
  const result = await c.query(
    'insert into market.gateway_log(id,sale,kind,provider_id) values($1,$2,$3,$4) on conflict do nothing',
    [id, o.id, kind, providerId],
  )
  return result.rowCount === 1
}
async function post(
  c: PoolClient,
  o: Sale,
  amount: number,
  reference: string,
  kind: 'payment' | 'refund',
) {
  const event = crypto.randomUUID()
  await c.query('insert into market.events(id,sale,status,reason) values($1,$2,$3,$4)', [
    event,
    o.id,
    kind,
    reference,
  ])
  const table = kind === 'payment' ? 'payments' : 'refunds'
  await c.query(
    'insert into market.' + table + "(id,sale,amount,method,reference) values($1,$2,$3,'razorpay',$4)",
    [event, o.id, amount, reference],
  )
  await c.query("set local market.verified='yes'")
}
// Caller locks the order for the entire transition. Never account an authorization as money.
export async function recordPayment(c: PoolClient, o: Sale, raw: unknown) {
  const p = paymentSchema.parse(raw)
  if (p.order_id !== o.gateway_id || p.amount !== o.total || !p.id.startsWith('pay_'))
    throw Error('PAYMENT')
  const captured = p.status === 'captured' || p.status === 'refunded'
  if (captured !== p.captured) throw Error('PAYMENT')
  if (o.capture_id) {
    if (captured && o.capture_id !== p.id) throw Error('PAYMENT')
    return
  }
  if (!captured) {
    if (o.status !== 'placed' || (o.payment_state === 'authorized' && p.status !== 'authorized')) return
    const state = p.status === 'created' ? 'processing' : p.status
    if (state !== o.payment_state) {
      await c.query('update market.orders set payment_state=$2,payment_error=$3 where id=$1', [
        o.id,
        state,
        p.error_code || null,
      ])
      await log(c, o, state, p.id)
    }
    return
  }
  await post(c, o, p.amount, p.id, 'payment')
  await c.query(
    "update market.orders set capture_id=$2,paid=total,payment_state='captured',gateway_method=$3,payment_error=null where id=$1",
    [o.id, p.id, p.method],
  )
  o.capture_id = p.id
  o.paid = p.amount
  await log(c, o, 'captured', p.id)
}
export async function recordRefund(c: PoolClient, o: Sale, raw: unknown) {
  const r = refundSchema.parse(raw)
  if (!r.id.startsWith('rfnd_') || r.payment_id !== o.capture_id) throw Error('PAYMENT')
  const prior = (
    await c.query(
      'select * from market.gateway_returns where sale=$1 and (provider_id=$2 or id::text=$3) for update',
      [o.id, r.id, r.receipt || ''],
    )
  ).rows[0]
  if (prior && (prior.amount !== r.amount || (prior.provider_id && prior.provider_id !== r.id)))
    throw Error('PAYMENT')
  if (
    prior?.state === 'processed' ||
    prior?.state === r.status ||
    (prior?.state === 'failed' && r.status === 'pending')
  )
    return
  if (prior)
    await c.query(
      'update market.gateway_returns set state=$2,provider_id=$3,updated=now() where id=$1',
      [prior.id, r.status, r.id],
    )
  else
    await c.query(
      "insert into market.gateway_returns(id,sale,amount,provider_id,state,reason) values(gen_random_uuid(),$1,$2,$3,$4,'Razorpay dashboard')",
      [o.id, r.amount, r.id, r.status],
    )
  if (r.status === 'processed') {
    await post(c, o, r.amount, r.id, 'refund')
    await c.query(
      "update market.orders set refunded=refunded+$2,payment_state=case when refunded+$2=paid then 'refunded' else 'partially refunded' end where id=$1",
      [o.id, r.amount],
    )
    o.refunded += r.amount
  } else if (o.refunded < o.paid)
    await c.query('update market.orders set payment_state=$2 where id=$1', [o.id, 'refund ' + r.status])
  await log(c, o, 'refund ' + r.status, r.id)
}
export async function reconcile(c: PoolClient, o: Sale, paymentId?: string, refundId?: string) {
  if (!o.gateway_id) return
  const sdk = provider()
  const payments =
    paymentId || o.capture_id
      ? [await sdk.payments.fetch((paymentId || o.capture_id)!)]
      : (await sdk.orders.fetchPayments(o.gateway_id)).items
  const candidates = payments
    .map((p) => paymentSchema.parse(p))
    .sort(
      (a, b) =>
        Number(b.captured) - Number(a.captured) ||
        Number(b.status === 'authorized') - Number(a.status === 'authorized') ||
        b.created_at - a.created_at,
    )
  if (candidates[0]) {
    if (paymentId && candidates[0].id !== paymentId) throw Error('PAYMENT')
    await recordPayment(c, o, candidates[0])
  }
  if (refundId) {
    const refund = await sdk.refunds.fetch(refundId)
    if (refund.id !== refundId) throw Error('PAYMENT')
    await recordRefund(c, o, refund)
  } else if (o.capture_id && !paymentId) {
    for (let skip = 0; ; skip += 100) {
      const page = await sdk.payments.fetchMultipleRefund(o.capture_id, { count: 100, skip })
      for (const r of page.items) await recordRefund(c, o, r)
      if (page.items.length < 100) break
    }
  }
}
