import { json, type RequestHandler } from '@sveltejs/kit'
import { ZodError } from 'zod'
import { cookie, rpc, checkoutReady } from '../../../lib/server/db'
import { admin, otp, ownerLogin, rate } from '../../../lib/server/auth'
import { actions, edits } from '../../../lib/server/validate'
import { upload } from '../../../lib/server/upload'
import { config } from '../../../lib/server/gateway'
import { database } from '../../../lib/server/db'
import { paymentAction, webhook } from '../../../lib/server/payments'
export const GET: RequestHandler = async (e) => {
  if (e.params.path !== 'me') return json({ code: 'DENIED' }, { status: 403 })
  const token = e.cookies.get('customer')
  return json({ data: token ? await rpc('me', {}, token) : null })
}
export const POST: RequestHandler = async (e) => {
  const path = e.params.path || '',
    isAdmin = path.startsWith('admin/'),
    op = isAdmin ? path.slice(6) : path
  const ok = (data: unknown) => json({ data })
  try {
    if (path === 'payments/webhook') return await webhook(e)
    const size = Number(e.request.headers.get('content-length'))
    if (size > 400000 || !size) throw Error('INPUT')
    if (op === 'upload' && isAdmin) {
      await admin(e, true)
      await rate(e, 'upload', 24)
      return ok(await upload(await e.request.arrayBuffer()))
    }
    if (
      !e.request.headers.get('content-type')?.startsWith('application/json') ||
      size > (isAdmin ? 350000 : 16000)
    )
      throw Error('INPUT')
    const p = await e.request.json()
    if (op.startsWith('payments/')) return ok(await paymentAction(e, path, p))
    if (op === 'logout') {
      const k = isAdmin ? 'owner' : 'customer'
      await rpc('logout', {}, e.cookies.get(k))
      cookie(e, k, '', 0)
      return ok(true)
    }
    if (isAdmin && ['password', 'totp'].includes(op)) return ok(await ownerLogin(e, op, p))
    if (!isAdmin && ['send', 'verify'].includes(op)) return ok(await otp(e, op, p))
    const schema = isAdmin ? edits : actions
    if (!Object.hasOwn(schema, op)) throw Error('DENIED')
    const key = isAdmin
      ? await admin(e, ['settings', 'import', 'revoke', 'resolve'].includes(op) || p.status === 'refund')
      : e.cookies.get('customer')
    if (!key && op === 'me') return ok(null)
    if (!key) throw Error('AUTH')
    if (['place', 'quote'].includes(op) && !checkoutReady()) throw Error('CLOSED')
    if (op !== 'me') await rate(e, isAdmin ? 'admin' : 'actions')
    if (['quote', 'place'].includes(op) && p.payment === 'razorpay' && !config) throw Error('PAYMENT')
    if (['quote', 'place', 'orders', 'dashboard', 'transition'].includes(op))
      await (await database()).query('select market.expire_reservations()')
    return ok(await rpc(op, await schema[op].parseAsync(p), key))
  } catch (err) {
    const msg = err instanceof ZodError ? 'INPUT' : err instanceof Error ? err.message : ''
    const code =
      /^(RATE|SMS_LIMIT|AUTH|UNAVAILABLE|PROVIDER|WIDGET_CAPTCHA|CAPTCHA|DENIED|EXPIRED|CODE|FRESH|CLOSED|IMAGE|INPUT|STALE|SLOT|ZONE|PIN|MINIMUM|PAYMENT|STOCK|KEY|LIMIT|EMPTY|COUPON|STAGE|REASON|SLUG)$/.test(
        msg,
      )
        ? msg
        : 'UNAVAILABLE'
    const id = crypto.randomUUID()
    if (code === 'UNAVAILABLE') console.error('Operation failed', id)
    return json(
      { code, id },
      {
        status:
          code === 'AUTH'
            ? 401
            : code === 'DENIED'
              ? 403
              : code === 'RATE' || code === 'SMS_LIMIT'
                ? 429
                : code === 'UNAVAILABLE' || code === 'PROVIDER' || code === 'WIDGET_CAPTCHA'
                  ? 503
                  : 400,
      },
    )
  }
}
