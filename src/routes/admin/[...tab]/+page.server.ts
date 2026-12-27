import { redirect, error, type RequestEvent } from '@sveltejs/kit'
import { admin } from '../../../lib/server/auth'
import { checkoutReady, local, origin, rpc } from '../../../lib/server/db'
import type { Dashboard } from '../../../lib/model'
export async function load(e: RequestEvent) {
  const tab = e.params.tab || 'today'
  if (tab === 'login') return { tab, db: null }
  const secret = await admin(e, ['reports'].includes(tab)).catch(() => null)
  if (!secret) redirect(303, '/admin/login')
  if (
    ![
      'today',
      'orders',
      'products',
      'stock',
      'more',
      'customers',
      'delivery',
      'promotions',
      'reports',
      'settings',
      'categories',
      'audit',
      'payments',
    ].includes(tab)
  )
    error(404, 'Not found')
  return {
    tab,
    db: await rpc<Dashboard>('dashboard', { report: ['today', 'reports'].includes(tab) }, secret),
    configured: !!checkoutReady(),
    origin: origin(),
    local,
  }
}
