import type { RequestEvent } from '@sveltejs/kit'
import { timingSafeEqual } from 'node:crypto'
import { cfg, local, worker, origin, loginReady, cookie, hash, random, rpc } from './db'
import type { Tables } from './database.generated'
import { phone } from '../model'
import { z } from 'zod'
type Widget = {
  type: string
  message: string
  reqId?: string
  identifier?: string
  data?: { identifier?: string }
}
async function widget(action: string, p: object): Promise<Widget> {
  const res = await fetch('https://api.msg91.com/api/v5/widget/' + action, {
    method: 'POST',
    headers: { authkey: cfg().MSG91_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
    signal: AbortSignal.timeout(8000),
  })
  const data = (await res.json().catch(() => null)) as Widget | null
  if (!res.ok || data?.type !== 'success') {
    // MSG91 can return HTTP 200 for a widget configuration error, even after
    // our Turnstile check succeeds. Never return its raw response to the caller.
    const message = typeof data?.message === 'string' ? data.message : ''
    if (/invalid captcha token/i.test(message)) throw Error('WIDGET_CAPTCHA')
    if (res.status === 429) throw Error('RATE')
    if (
      res.ok &&
      data?.type === 'error' &&
      action === 'verifyOtp' &&
      !/authkey|authentication|permission|access denied|widget/i.test(message)
    )
      throw Error('CODE')
    throw Error('PROVIDER')
  }
  return data
}
export async function rate(e: RequestEvent, k: string, max = 100, seconds = 60) {
  const ip = await hash(e.getClientAddress())
  if (!(await rpc('rate', { bucket: k + ip, max, seconds }))) throw Error('RATE')
  return ip
}
export async function otp(e: RequestEvent, op: string, p: unknown) {
  if (!loginReady()) throw Error('UNAVAILABLE')
  const ip = await rate(e, 'otp', 20, 600)
  const current = e.cookies.get('challenge') || ''
  const widgetId = cfg().MSG91_WIDGET
  if (op === 'send') {
    const input = z
      .object({
        phone: z
          .string()
          .transform(phone)
          .pipe(z.string().regex(/^[6-9]\d{9}$/)),
        captcha: z.string().max(2048).optional(),
        channel: z.enum(['sms', 'whatsapp']),
      })
      .parse(p)
    const primary = local || cfg().WHATSAPP_CHANNEL ? 'whatsapp' : 'sms'
    if (input.channel === 'whatsapp' && primary !== 'whatsapp') throw Error('UNAVAILABLE')
    if (worker) {
      if (!input.captcha) throw Error('CAPTCHA')
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({
          secret: cfg().TURNSTILE_SECRET!,
          response: input.captcha,
          remoteip: e.getClientAddress(),
        }),
        signal: AbortSignal.timeout(6000),
      })
      const result = (await response.json()) as { success: boolean; action: string; hostname: string }
      if (
        !response.ok ||
        !result.success ||
        result.action !== 'login' ||
        result.hostname !== new URL(origin()).hostname
      )
        throw Error('CAPTCHA')
    }
    const secret = random(),
      h = await hash(secret)
    const prev = await rpc<string>(
      'begin',
      { phone: input.phone, hash: h, channel: input.channel, ip },
      current,
    )
    if (!prev && primary !== input.channel) throw Error('EXPIRED')
    if (worker) {
      // Reserve before each provider call, including retries and ambiguous network failures.
      // The shared Postgres counter outlives the longest Asia/Kolkata calendar month.
      const month = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7)
      const allowed = await rpc<boolean>('rate', {
        bucket: 'sms-month:' + month,
        max: 30,
        seconds: 32 * 86400,
      })
      if (allowed !== true) throw Error('SMS_LIMIT')
    }
    const result =
      import.meta.env.DEV && local
        ? { message: random(), reqId: '' }
        : prev
          ? await widget('retryOtp', {
              widgetId,
              reqId: prev,
              // MSG91's default SMS-only widget selects its own retry channel.
              retryChannel:
                input.channel === 'whatsapp'
                  ? cfg().WHATSAPP_CHANNEL
                  : cfg().SMS_CHANNEL === 'default'
                    ? undefined
                    : cfg().SMS_CHANNEL,
            })
          : await widget('sendOtp', { widgetId, identifier: '91' + input.phone })
    const req = z
      .string()
      .min(1)
      .max(256)
      .parse(result.reqId || result.message)
    await rpc('sent', { hash: h, req })
    cookie(e, 'challenge', secret, 300)
    return true
  }
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(p)
  const ch = await rpc<Pick<Tables['challenges'], 'phone' | 'req'>>('attempt', {}, current)
  if (import.meta.env.DEV && local) {
    if (!(await import('./dev')).validate(code)) throw Error('CODE')
  } else {
    const proof = await widget('verifyOtp', { widgetId, reqId: ch.req, otp: code })
    const result = await widget('verifyAccessToken', { 'access-token': proof.message })
    const identity = result.identifier || result.data?.identifier || result.message
    if (typeof identity !== 'string' || phone(identity) !== ch.phone) throw Error('CODE')
  }
  const session = random()
  await rpc(
    'consume',
    {
      hash: await hash(session),
      old: await hash(e.cookies.get('customer') || ''),
      req: ch.req,
      phone: ch.phone,
    },
    current,
  )
  cookie(e, 'challenge', '', 0)
  cookie(e, 'customer', session, 2592000)
  return true
}
import { TOTP } from 'otpauth'
async function identity() {
  if (import.meta.env.DEV && local) return (await import('./dev')).owner().id as string
  return z.uuid().parse(cfg().OWNER_ID)
}
export async function ownerLogin(e: RequestEvent, op: string, p: unknown) {
  await rate(e, 'owner', 12, 600)
  if (op === 'password') {
    const input = z.object({ email: z.string().email(), password: z.string().max(200) }).parse(p)
    const token = random(),
      secret = ''
    let factor = random()
    if (import.meta.env.DEV && local) {
      const dev = await import('./dev')
      const o = dev.owner()
      if (o.email !== input.email || o.password !== input.password) throw Error('DENIED')
      if (
        dev.demoActive() &&
        (dev.forwardedDemo(e) ||
          (e.url.origin === 'http://127.0.0.1:5173' && e.getClientAddress() === '127.0.0.1'))
      ) {
        await issueOwner(e, 'demo.' + token)
        return { signedIn: true }
      }
    } else if (worker) {
      // A dashboard paste can add whitespace to the secret or use uppercase hex.
      // Compare the password exactly as entered.
      const expected = cfg().CF_OWNER_PASSWORD_SHA256?.trim().toLowerCase()
      if (
        !expected ||
        !/^[a-f0-9]{64}$/.test(expected) ||
        !cfg().OWNER_TOTP_SECRET ||
        !timingSafeEqual(Buffer.from(await hash(input.password)), Buffer.from(expected)) ||
        input.email.toLowerCase() !== cfg().CF_OWNER_EMAIL?.trim().toLowerCase()
      )
        throw Error('DENIED')
      factor = await identity()
    } else {
      const { createClient } = await import('@aws-amplifygen3/backend-client-js')
      const client = createClient(cfg().AMPLIFY_BACKEND_URL!, cfg().AMPLIFY_BACKEND_PUBLISHABLE_KEY!)
      const { data, error } = await client.auth.signIn.email(input)
      if (
        error ||
        !data?.session ||
        !data.user ||
        data.user.id !== (await identity()) ||
        !cfg().OWNER_TOTP_SECRET
      )
        throw Error('DENIED')
      factor = data.user.id
    }
    const binding = random()
    await rpc('rate', { bucket: 'login' + (await hash(binding + token + factor)), max: 1, seconds: 300 })
    cookie(e, 'pending', token, 300)
    cookie(e, 'factor', factor, 300)
    cookie(e, 'binding', binding, 300)
    return { secret }
  }
  const code = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(p).code
  const pending = e.cookies.get('pending'),
    factor = e.cookies.get('factor'),
    binding = e.cookies.get('binding')
  if (
    !pending ||
    !factor ||
    !binding ||
    !(await rpc('take_login', { bucket_name: 'login' + (await hash(binding + pending + factor)) }))
  )
    throw Error('EXPIRED')
  const token = random()
  if (import.meta.env.DEV && local) {
    if (!(await import('./dev')).totp(code)) throw Error('DENIED')
  } else {
    if (factor !== (await identity()) || !cfg().OWNER_TOTP_SECRET) throw Error('DENIED')
    const delta = new TOTP({ secret: cfg().OWNER_TOTP_SECRET! }).validate({ token: code, window: 1 })
    if (
      delta === null ||
      !(await rpc('rate', {
        bucket: 'mfa' + factor + ':' + (Math.floor(Date.now() / 30000) + delta),
        max: 1,
        seconds: 120,
      }))
    )
      throw Error('DENIED')
  }
  return issueOwner(e, token)
}
async function issueOwner(e: RequestEvent, token: string) {
  const id = await identity()
  await rpc('issue', { id, hash: await hash(token) })
  for (const k of ['pending', 'factor', 'binding']) cookie(e, k, '', 0)
  cookie(e, 'owner', token, 3600)
  return true
}
export async function admin(e: RequestEvent, fresh = false) {
  const token = e.cookies.get('owner')
  if (!token) throw Error('DENIED')
  if (import.meta.env.DEV && local && token.startsWith('demo.') && !(await import('./dev')).demoActive())
    throw Error('DENIED')
  const check = await rpc<{ id: string; fresh: boolean }>('check', {}, token)
  if (!check || check.id !== (await identity())) throw Error('DENIED')
  if (fresh && !check.fresh) throw Error('FRESH')
  return token
}
