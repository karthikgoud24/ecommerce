import type { RequestEvent } from '@sveltejs/kit'
import { cfg, local, loginReady, origin, cookie, hash, random, rpc } from './db'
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
  if (!res.ok) throw Error('PROVIDER')
  const data = (await res.json()) as Widget
  if (data.type !== 'success') throw Error(action.startsWith('verify') ? 'CODE' : 'PROVIDER')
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
        captcha: z.string().max(2048),
        channel: z.enum(['sms', 'whatsapp']),
      })
      .parse(p)
    const primary = local || cfg().WHATSAPP_CHANNEL ? 'whatsapp' : 'sms'
    if (!local) {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: cfg().TURNSTILE_SECRET!, response: input.captcha }),
      })
      const check = await res.json()
      if (!check.success || check.action !== 'login' || check.hostname !== new URL(origin()).hostname)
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
    const result =
      import.meta.env.DEV && local
        ? { message: random(), reqId: '' }
        : prev
          ? await widget('retryOtp', {
              widgetId,
              reqId: prev,
              retryChannel: input.channel === 'sms' ? cfg().SMS_CHANNEL : cfg().WHATSAPP_CHANNEL,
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
type AuthUser = { id: string; factors?: { id: string; status: string; factor_type: string }[] }
async function auth<T>(path: string, token?: string, body?: object): Promise<T> {
  const r = await fetch(cfg().SUPABASE_URL + '/auth/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: cfg().AUTH_KEY!,
      'Content-Type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(7000),
  })
  if (!r.ok) throw Error('DENIED')
  return r.json()
}
async function identity(token: string, verified = true) {
  if (import.meta.env.DEV && local) return (await import('./dev')).owner().id as string
  const user = await auth<AuthUser>('user', token)
  const jwt = JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')))
  if (
    user.id !== cfg().OWNER_ID ||
    jwt.sub !== user.id ||
    jwt.exp * 1000 <= Date.now() ||
    (verified &&
      (jwt.aal !== 'aal2' ||
        !user.factors?.some((f) => f.status === 'verified' && f.factor_type === 'totp')))
  )
    throw Error('DENIED')
  return user.id
}
export async function ownerLogin(e: RequestEvent, op: string, p: unknown) {
  await rate(e, 'owner', 12, 600)
  if (op === 'password') {
    const input = z.object({ email: z.string().email(), password: z.string().max(200) }).parse(p)
    let token = random(),
      factor = random(),
      secret = ''
    if (import.meta.env.DEV && local) {
      const o = (await import('./dev')).owner()
      if (o.email !== input.email || o.password !== input.password) throw Error('DENIED')
    } else {
      const session = await auth<{ access_token: string; user: AuthUser }>(
        'token?grant_type=password',
        undefined,
        input,
      )
      token = session.access_token
      const id = await identity(token, false)
      const record = await rpc<{ enroll: boolean }>('owner', { id })
      if (!record) throw Error('DENIED')
      const existing = session.user.factors?.find(
        (f) => f.factor_type === 'totp' && f.status === 'verified',
      )
      if (existing) factor = existing.id
      else {
        if (!record.enroll) throw Error('DENIED')
        const res = await auth<{ id: string; totp: { secret: string } }>('factors', token, {
          factor_type: 'totp',
        })
        factor = res.id
        secret = res.totp.secret
      }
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
    throw Error('DENIED')
  let token = random()
  if (import.meta.env.DEV && local) {
    if (!(await import('./dev')).totp(code)) throw Error('DENIED')
  } else {
    const path = 'factors/' + z.uuid().parse(factor)
    const challenge = await auth<{ id: string }>(path + '/challenge', pending, {})
    token = (
      await auth<{ access_token: string }>(path + '/verify', pending, {
        challenge_id: challenge.id,
        code,
      })
    ).access_token
  }
  const id = await identity(token)
  await rpc('issue', { id, hash: await hash(token) })
  for (const k of ['pending', 'factor', 'binding']) cookie(e, k, '', 0)
  cookie(e, 'owner', token, 3600)
  return true
}
export async function admin(e: RequestEvent, fresh = false) {
  const token = e.cookies.get('owner')
  if (!token) throw Error('DENIED')
  const check = await rpc<{ id: string; fresh: boolean }>('check', {}, token)
  if (!check || check.id !== (await identity(token))) throw Error('DENIED')
  if (fresh && !check.fresh) throw Error('FRESH')
  return token
}
