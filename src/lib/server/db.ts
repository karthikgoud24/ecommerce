const dev = import.meta.env.DEV
import type { RequestEvent } from '@sveltejs/kit'
import type { Catalogue } from '../model'
export const cfg = () => process.env
export const local = dev && !process.env.AMPLIFY_BACKEND_URL && !process.env.AMPLIFY_BACKEND_BRANCH_ARN
export const live = () => !dev && cfg().STAGE === 'production'
export function origin() {
  const v = cfg().SHOP_ORIGIN || ''
  try {
    const u = new URL(v)
    if (u.protocol === 'https:' && u.origin === v) return v
  } catch {
    return ''
  }
  return ''
}
export const ready = () =>
  local || Boolean(cfg().AMPLIFY_BACKEND_URL || cfg().AMPLIFY_BACKEND_BRANCH_ARN)
export const loginReady = () =>
  local ||
  (live() &&
    ready() &&
    cfg().MSG91_KEY &&
    cfg().MSG91_WIDGET &&
    origin() &&
    cfg().OTP_PROTECTION_VERIFIED === 'yes' &&
    cfg().SMS_CHANNEL &&
    cfg().OTP_VERIFIED === 'yes')
export const random = () => crypto.randomUUID() + crypto.randomUUID()
export async function hash(s: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
    (x) => x.toString(16).padStart(2, '0'),
  ).join('')
}
export function cookie(e: RequestEvent, k: string, v: string, maxAge: number) {
  e.cookies.set(k, v, { httpOnly: true, sameSite: 'lax', secure: !dev, path: '/', maxAge })
}
export async function rpc<T = unknown>(op: string, p: unknown = {}, secret = ''): Promise<T> {
  const token = secret ? await hash(secret) : ''
  if (import.meta.env.DEV && local) return (await import('./dev')).local(op, p, token)
  if (!ready()) throw Error('UNAVAILABLE')
  const db = await database()
  if (op === 'take_login')
    return (
      await db.query('select public.take_login($1) ok', [(p as { bucket_name: string }).bucket_name])
    ).rows[0].ok
  return (await db.query('select public.market_api($1,$2,$3) data', [op, p, token])).rows[0].data
}
import { config as gateway } from './gateway'
import pg from 'pg'
import { createDatabaseConnector } from '@aws-amplifygen3/db-js'
let pool: Promise<pg.Pool> | undefined
async function connect() {
  const config = await createDatabaseConnector().pgConfig()
  return new pg.Pool({ ...config, max: 3 })
}
export async function database() {
  if (import.meta.env.DEV && local) return (await import('./dev')).db
  return (pool ??= connect().catch((error) => {
    pool = undefined
    throw error
  }))
}
export async function catalog() {
  await (await database()).query('select market.expire_reservations()')
  const data = await rpc<Catalogue>('catalogue')
  if (!Array.isArray(data.products) || !data.shop?.name || !data.zones) throw Error('UNAVAILABLE')
  if (!gateway) data.shop.payments = data.shop.payments.filter((m) => m !== 'razorpay')
  if (!loginReady() || !data.shop.payments.length) data.shop.enabled = false
  return data
}
