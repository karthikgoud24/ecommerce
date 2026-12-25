import {
  day,
  type Dashboard,
  type Order,
  type Shop,
  type Product,
  type Zone,
  type Coupon,
  type Pack,
  type Category,
} from './model'
export const tabs = [
  'today',
  'orders',
  'products',
  'stock',
  'more',
  'categories',
  'customers',
  'delivery',
  'promotions',
  'reports',
  'settings',
  'audit',
]
export const pack = () =>
  ({
    sku: '',
    basis: 'gross',
    raw: 500,
    weight: 500,
    cut: 'whole',
    details: '',
    fee: 0,
    price: 0,
    yield_g: null,
  }) as Pack
export const fish = () =>
  ({
    name: '',
    te: '',
    slug: '',
    aliases: '',
    description: '',
    descriptionTe: '',
    categories: [],
    photos: [],
    rank: 0,
    sold: false,
    featured: false,
    packs: [pack()],
    state: 'draft',
  }) as unknown as Product
export const zone = () =>
  ({
    name: '',
    pin: '',
    pickup: false,
    priority: 1,
    slots: [],
    times: [],
    closed: [],
    days: [],
    lead: 30,
    cutoff: '',
    capacity: 1,
    paused: true,
    fee: 0,
    minimum: 0,
    free: 0,
    radius: 0,
  }) as unknown as Zone
export const coupon = () =>
  ({
    code: '',
    limit: 1,
    per: 1,
    products: [],
    cap: 0,
    minimum: 0,
    amount: 0,
    type: 'flat',
    state: 'draft',
  }) as unknown as Coupon
export const category = (): Category => ({ id: '', name: '', te: '', rank: 1 })
export const productText: {
  [k: string]: keyof Pick<
    Product,
    'name' | 'te' | 'slug' | 'aliases' | 'tags' | 'source' | 'seo' | 'description' | 'descriptionTe'
  >
} = {
  'English name': 'name',
  'Telugu name': 'te',
  'URL slug': 'slug',
  'Search aliases': 'aliases',
  Tags: 'tags',
  Source: 'source',
  'SEO summary': 'seo',
  Description: 'description',
  'Telugu description': 'descriptionTe',
}
export const settingsText: {
  [k: string]: keyof Omit<
    Shop,
    'lat' | 'lng' | 'enabled' | 'verified' | 'languages' | 'payments' | 'threshold' | 'daily' | 'tax'
  >
} = {
  'Shop name': 'name',
  'Telugu name': 'te',
  'Support number': 'phone',
  'Shop address': 'location',
  'Opening hours': 'hours',
  'Hours in Telugu': 'hoursTe',
  'GST ID': 'gst',
  'Food business ID': 'licence',
  Announcement: 'announcement',
  'Announcement in Telugu': 'announcementTe',
  About: 'about',
  'About in Telugu': 'aboutTe',
  FAQ: 'faq',
  'FAQ in Telugu': 'faqTe',
  'Policies including privacy': 'policy',
  'Policies in Telugu': 'policyTe',
  'SEO summary': 'seo',
}
export const actions = (o: Order): string[] =>
  (
    ({
      placed: ['accepted', 'rejected'],
      accepted: ['preparing', 'cancelled'],
      preparing: ['packed', 'cancelled'],
      packed: [o.snapshot.pickup ? 'ready' : 'out', 'cancelled'],
      out: ['delivered', 'failed'],
      ready: ['collected', 'cancelled'],
    }) as Record<string, string[]>
  )[o.status] || []
export const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
export function download(name: string, data: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([data], { type: name.endsWith('csv') ? 'text/csv' : 'application/json' }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function reports(db: Dashboard, start: string, end: string) {
  const inside = (s: string) => day(new Date(s)) >= start && day(new Date(s)) <= end
  if (db.statistics) {
    const insideDay = (r: { d: string }) => r.d >= start && r.d <= end
    const data = db.statistics
    const dates: Record<string, number> = {},
      sku: Record<string, number> = {}
    const metrics = {
      Booked: 0,
      Outstanding: 0,
      Cash: 0,
      UPI: 0,
      Refunded: 0,
      Delivery: 0,
      Purchases: 0,
    }
    let cancelled = 0
    for (const entry of data.daily.filter(insideDay)) {
      metrics.Booked += entry.revenue || 0
      dates[entry.d] = entry.revenue || 0
      metrics.Outstanding += entry.outstanding || 0
      metrics.Delivery += entry.shipping || 0
      cancelled += entry.cancelled
    }
    for (const { sku: id, subtotal } of data.sku.filter(insideDay)) sku[id] = (sku[id] || 0) + subtotal
    for (const entry of data.cashbook.filter(insideDay))
      metrics[entry.method === 'cash' ? 'Cash' : entry.method === 'upi' ? 'UPI' : 'Refunded'] +=
        entry.amount
    const bins = db.batches.filter((b) => inside(b.received))
    metrics.Purchases = bins.reduce((s, b) => s + (b.cost || 0), 0)
    return {
      dates,
      sku,
      metrics,
      cancelled,
      valid: data.due.filter(insideDay),
      missing: bins.some((b) => b.cost === null),
      waste: data.losses.filter(insideDay).reduce((s, b) => s + b.waste, 0),
    }
  }
  const bookings = db.orders.filter((o) => inside(o.created)),
    valid = bookings.filter((o) => !['failed', 'rejected', 'cancelled'].includes(o.status)),
    payments = db.orders.flatMap((o) => o.payments).filter((p) => inside(p.created))
  const revenue = valid.reduce((s, o) => s + o.total, 0),
    dates: Record<string, number> = {},
    sku: Record<string, number> = {}
  for (const o of valid) {
    const d = day(new Date(o.created))
    dates[d] = (dates[d] || 0) + o.total
    for (const x of o.snapshot.items) sku[x.sku] = (sku[x.sku] || 0) + (x.price + x.fee) * x.qty
  }
  const bins = db.batches.filter((b) => inside(b.received))
  return {
    dates,
    sku,
    valid,
    cancelled: bookings.length - valid.length,
    waste: db.ledger
      .filter((l) => inside(l.created))
      .reduce((n, l) => n + (l.reason === 'prepared loss' ? l.qty : Math.max(-l.qty, 0)), 0),
    missing: bins.some((b) => b.cost === null),
    metrics: {
      Booked: revenue,
      Outstanding: valid.reduce((s, o) => s + o.total - o.paid, 0),
      Cash: payments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0),
      UPI: payments.filter((p) => p.method === 'upi').reduce((s, p) => s + p.amount, 0),
      Refunded: db.orders
        .flatMap((o) => o.refunds)
        .filter((r) => inside(r.created))
        .reduce((s, p) => s + p.amount, 0),
      Delivery: valid.reduce((s, o) => s + o.snapshot.delivery, 0),
      Purchases: bins.reduce((s, b) => s + (b.cost || 0), 0),
    },
  }
}
export async function photo(file: File, focus: number) {
  if (file.size > 12000000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a JPEG, PNG or WebP under 12 MB')
  const source = await createImageBitmap(file)
  if (source.width * source.height > 24000000 || Math.min(source.width, source.height) < 180)
    throw Error('Check image dimensions')
  const c = document.createElement('canvas')
  c.width = 960
  c.height = 720
  const ctx = c.getContext('2d')!,
    w = Math.min(source.width, (source.height * 4) / 3),
    h = w * 0.75
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 960, 720)
  ctx.drawImage(
    source,
    ((source.width - w) * focus) / 100,
    ((source.height - h) * focus) / 100,
    w,
    h,
    0,
    0,
    960,
    720,
  )
  source.close()
  const blob = await new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(Error('WebP not supported'))), 'image/webp', 0.8),
  )
  const response = await fetch('/api/admin/upload', { method: 'POST', body: blob })
  const body = await response.json()
  if (!response.ok) throw Error(body.code)
  return body.data as string
}
