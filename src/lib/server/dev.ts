import { pool, dir } from '../../../scripts/cluster.mjs'
import fs from 'node:fs'
import { TOTP } from 'otpauth'
export const db = pool()
export async function local(op: string, p: unknown, token: string) {
  if (op === 'take_login')
    return (
      await db.query('select public.take_login($1) ok', [(p as { bucket_name: string }).bucket_name])
    ).rows[0].ok
  return (await db.query('select public.market_api($1,$2,$3) data', [op, p, token])).rows[0].data
}
export function owner() {
  return JSON.parse(fs.readFileSync(dir + '/owner.json', 'utf8'))
}
export function demoActive() {
  if (process.env.SHORE_E2E === 'yes') return false
  const start = fs.statSync(dir + '/admin-demo', { throwIfNoEntry: false })?.mtimeMs
  return !!start && Date.now() >= start && Date.now() < start + 2 * 60 * 60 * 1000
}
export function forwardedDemo(event: import('@sveltejs/kit').RequestEvent) {
  const origin = event.request.headers.get('origin')
  if (!origin || !/^https:\/\/[a-z0-9-]+-5173\.[a-z0-9]+\.devtunnels\.ms$/.test(origin)) return false
  if (!['127.0.0.1', '::1'].includes(event.getClientAddress()) || process.env.SHORE_E2E === 'yes')
    return false
  const host = event.url.hostname
  return (
    (['localhost', '127.0.0.1', '[::1]'].includes(host) || host === new URL(origin).hostname) &&
    fs.existsSync(dir + '/admin-demo') &&
    fs.readFileSync(dir + '/admin-demo', 'utf8').trim() === origin
  )
}
export function totp(code: string) {
  return new TOTP({ secret: owner().secret }).validate({ token: code, window: 1 }) !== null
}
export function save(path: string, data: Uint8Array) {
  fs.mkdirSync('.local/uploads', { recursive: true })
  fs.writeFileSync('.local/uploads/' + path, data)
}
export const validate = (code: string) => code === '246810'
