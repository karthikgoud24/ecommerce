import { pool, dir } from '../../../scripts/cluster.mjs'
import fs from 'node:fs'
import { TOTP } from 'otpauth'
const db = pool()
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
export function totp(code: string) {
  return new TOTP({ secret: owner().secret }).validate({ token: code, window: 1 }) !== null
}
export function save(path: string, data: Uint8Array) {
  fs.mkdirSync('.local/uploads', { recursive: true })
  fs.writeFileSync('.local/uploads/' + path, data)
}
export const validate = (code: string) => code === '246810'
