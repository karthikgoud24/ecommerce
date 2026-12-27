import { AsyncLocalStorage } from 'node:async_hooks'
const dev = import.meta.env.DEV
export const worker = import.meta.env.MODE === 'cloudflare'
export const indexable = () => !worker && live()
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
  local ||
  (worker
    ? Boolean(cfg().CF_DATABASE_URL)
    : Boolean(cfg().AMPLIFY_BACKEND_URL || cfg().AMPLIFY_BACKEND_BRANCH_ARN))
export const loginReady = () =>
  local ||
  ((worker ? cfg().STAGE === 'cloudflare' && cfg().TURNSTILE_SECRET && cfg().TURNSTILE_SITE : live()) &&
    ready() &&
    cfg().MSG91_KEY &&
    cfg().MSG91_WIDGET &&
    origin() &&
    (worker || cfg().OTP_PROTECTION_VERIFIED === 'yes') &&
    cfg().SMS_CHANNEL &&
    (worker ? cfg().SMS_LOGIN_ENABLED === 'yes' : cfg().OTP_VERIFIED === 'yes'))
// Enabling SMS sign-in alone must never open the shop for orders.
export const checkoutReady = () => loginReady() && (!worker || cfg().OTP_VERIFIED === 'yes')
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
// Sockets belong to a single Worker request. The upstream pool handles reuse.
const requests = new AsyncLocalStorage<{ pool?: pg.Pool }>()
export async function withDatabase<T>(run: () => Promise<T>) {
  if (!worker) return run()
  const scope: { pool?: pg.Pool } = {}
  try {
    return await requests.run(scope, run)
  } finally {
    await scope.pool?.end()
  }
}
let pool: Promise<pg.Pool> | undefined
async function connect() {
  const { createDatabaseConnector } = await import('@aws-amplifygen3/db-js')
  const config = await createDatabaseConnector().pgConfig()
  return new pg.Pool({ ...config, max: 3 })
}
export async function database() {
  if (import.meta.env.DEV && local) return (await import('./dev')).db
  if (worker) {
    const scope = requests.getStore()
    const url = cfg().CF_DATABASE_URL
    if (!scope || !url) throw Error('UNAVAILABLE')
    const connection = new URL(url)
    if (!['postgres:', 'postgresql:'].includes(connection.protocol)) throw Error('UNAVAILABLE')
    // Discard URL parameters that could override certificate validation.
    connection.search = ''
    const localDB =
      connection.hostname === '127.0.0.1' && connection.port === '55449' && cfg().STAGE === 'local'
    return (scope.pool ??= new pg.Pool({
      connectionString: connection.href,
      ssl: localDB ? false : { rejectUnauthorized: true },
      max: 1,
      connectionTimeoutMillis: 8000,
      query_timeout: 12000,
    }))
  }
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
  if (!checkoutReady() || !data.shop.payments.length) data.shop.enabled = false
  return data
}
