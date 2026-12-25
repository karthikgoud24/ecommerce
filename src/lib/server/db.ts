const dev = import.meta.env.DEV
import type { RequestEvent } from '@sveltejs/kit'
import type { Catalogue } from '../model'
export const cfg = () => process.env
export const local = dev && !process.env.SUPABASE_URL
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
  Boolean(
    origin() &&
    cfg().SUPABASE_URL?.startsWith('https://') &&
    cfg().SERVICE_KEY &&
    cfg().OWNER_ID &&
    cfg().AUTH_KEY,
  )
export const loginReady = () =>
  local ||
  (live() &&
    ready() &&
    cfg().MSG91_KEY &&
    cfg().MSG91_WIDGET &&
    cfg().TURNSTILE_SECRET &&
    cfg().TURNSTILE_SITE &&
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
  const key = cfg().SERVICE_KEY!
  const response = await fetch(
    cfg().SUPABASE_URL + '/rest/v1/rpc/' + (op === 'take_login' ? 'take_login' : 'market_api'),
    {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('ey') ? { authorization: 'Bearer ' + key } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(op === 'take_login' ? p : { op, p, token }),
      signal: AbortSignal.timeout(10000),
    },
  )
  const body = await response.json()
  if (!response.ok) throw Error(body.message || 'UNAVAILABLE')
  return body as T
}
export async function catalog() {
  const data = await rpc<Catalogue>('catalogue')
  if (!Array.isArray(data.products) || !data.shop?.name || !data.zones) throw Error('UNAVAILABLE')
  if (!loginReady()) data.shop.enabled = false
  return data
}
