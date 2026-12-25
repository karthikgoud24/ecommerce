export type Bag = Record<string, number>
export type Named = { name: string; te: string }
export type Pack = {
  id: string
  sku: string
  cut: string
  basis: string
  weight: number
  raw: number
  fee: number
  price: number
  details: string
  yield_g: number | null
}
export type Photo = { src: string; alt: string }
export type Product = Named & {
  id: string
  slug: string
  state: string
  rank: number
  aliases: string
  categories: string[]
  description: string
  descriptionTe: string
  source?: string
  seo?: string
  tags?: string
  from?: string
  until?: string
  featured: boolean
  sold: boolean
  stock: number
  hits: number
  packs: Pack[]
  photos: Photo[]
  reviews: { rating: number; body: string }[]
}
export type Category = Named & { id: string; rank: number; description?: string; descriptionTe?: string }
export type Zone = {
  id: string
  name: string
  priority: number
  pin: string
  pickup: boolean
  slots: string[]
  times: string[]
  days: string[]
  closed: string[]
  cutoff: string
  lead: number
  capacity: number
  fee: number
  minimum: number
  free: number
  radius: number
  paused: boolean
}
export type Shop = Named & {
  enabled: boolean
  verified: boolean
  phone: string
  location: string
  hours: string
  hoursTe: string
  gst: string
  licence: string
  languages: string[]
  logo: string
  hero: string
  announcement: string
  announcementTe: string
  about: string
  aboutTe: string
  policy: string
  policyTe: string
  faq: string
  faqTe: string
  seo: string
  daily: number
  threshold: number
  payments: string[]
  tax: number
  lat: number
  lng: number
}
export type Coupon = {
  code: string
  type: string
  amount: number
  cap: number
  minimum: number
  state: string
  products: string[]
  limit: number
  per: number
  from: string
  until: string
}
export type Catalogue = {
  shop: Shop
  categories: Category[]
  products: Product[]
  zones: Zone[]
  coupons: Coupon[]
  redirects: Record<string, string>
}
export type Address = {
  id?: string
  name: string
  phone: string
  label: string
  house: string
  street: string
  locality: string
  landmark: string
  city: string
  state: string
  pin: string
  notes: string
  lat?: number
  lng?: number
  accuracy?: number
  primary: boolean
}
export type Ticket = {
  id: string
  customer: string
  sale: string
  created: string
  kind: string
  body: string
  resolution: string
}
export type Me = {
  name: string
  phone: string
  addresses: Address[]
  favourites: string[]
  cart: Bag
  saved: Bag
  tickets: Ticket[]
}
export type Bill = {
  quote: string
  shop: string
  contact: string
  location: string
  gst: string
  items: (Pack & Named & { variant: string; product: string; qty: number })[]
  address: Address
  slot: string
  zone: string
  pickup: boolean
  name: string
  phone: string
  notes: string
  coupon: string
  payment: string
  subtotal: number
  prep: number
  discount: number
  delivery: number
  tax: number
  total: number
}
export type Payment = { created: string; method: string; amount: number; reference: string }
export type Order = {
  id: string
  customer: string
  ref: string
  created: string
  status: string
  starts: string
  total: number
  paid: number
  refunded: number
  snapshot: Bill
  internal: string
  driver: string
  events: { status: string; reason: string; created: string }[]
  payments: Payment[]
  refunds: Payment[]
}
export type Batch = {
  id: string
  product: string
  supplier: string
  received: string
  sell_by: string
  qty: number
  cost: number | null
  available: number
  committed: number
  consumed: number
  wasted: number
  notes: string
}
export type Dashboard = Catalogue & {
  statistics?: {
    daily: {
      d: string
      revenue: number | null
      outstanding: number | null
      shipping: number | null
      cancelled: number
    }[]
    sku: { d: string; sku: string; subtotal: number }[]
    due: { d: string; ref: string; total: number; paid: number }[]
    cashbook: { d: string; method: string; amount: number }[]
    losses: { d: string; waste: number }[]
  }
  orders: Order[]
  tickets: Ticket[]
  customers: { id: string; name: string; phone: string }[]
  audit: { action: string; object: string; created: string }[]
  ledger: { batch: string; created: string; qty: number; reason: string }[]
  batches: Batch[]
}
export const labels: Record<string, string[]> = {
  gross: ['Before cleaning', 'శుభ్రం చేయక ముందు'],
  net: ['Net weight', 'నికర బరువు'],
  piece: ['Piece', 'ముక్క'],
  whole: ['Whole', 'మొత్తం చేప'],
  cleaned: ['Cleaned', 'శుభ్రం చేసినది'],
  fry: ['Fry cut', 'వేపుడు కట్'],
  curry: ['Curry cut', 'కూర కట్'],
  boneless: ['Boneless', 'ముళ్లు లేకుండా'],
  cash: ['Cash', 'నగదు'],
  upi: ['UPI', 'యూపీఐ'],
  placed: ['Placed', 'అందింది'],
  accepted: ['Accepted', 'ఆమోదించారు'],
  preparing: ['Preparing', 'తయారవుతోంది'],
  packed: ['Packed', 'ప్యాక్ చేశారు'],
  ready: ['Ready for pickup', 'తీసుకోవచ్చు'],
  out: ['Out for delivery', 'డెలివరీకి బయలుదేరింది'],
  delivered: ['Delivered', 'అందించారు'],
  collected: ['Collected', 'తీసుకున్నారు'],
  rejected: ['Rejected', 'తిరస్కరించారు'],
  cancelled: ['Cancelled', 'రద్దయింది'],
  failed: ['Delivery failed', 'డెలివరీ కాలేదు'],
  payment: ['Payment received', 'చెల్లింపు అందింది'],
  refund: ['Refund', 'డబ్బు వాపసు'],
}
export const label = (k: string, te = false) => labels[k]?.[+te] || k
export const money = (p: number) =>
  '₹' +
  Math.trunc(p / 100).toLocaleString('en-IN') +
  (p % 100 ? '.' + String(Math.abs(p % 100)).padStart(2, '0') : '')
export const weight = (v: Pack, te = false) =>
  v.basis === 'piece'
    ? v.weight + ' ' + label('piece', te)
    : v.weight % 1000
      ? v.weight + (te ? ' గ్రా' : ' g')
      : v.weight / 1000 + (te ? ' కిలో' : ' kg')
export const time = (s: string, te = false) =>
  new Date(s).toLocaleString(te ? 'te-IN' : 'en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
export const day = (d = new Date()) => new Date(+d + 19800000).toISOString().slice(0, 10)
export const available = (p: Product, v?: Pack) =>
  !p.sold && (v ? v.raw <= p.stock : p.packs.some((x) => x.raw <= p.stock))
export const formatAddress = (a: Address) =>
  [a.house, a.street, a.landmark, a.locality, a.city, a.state, a.pin].filter(Boolean).join(', ')
export function search(p: Product, q: string) {
  const t = q.toLowerCase().trim(),
    s = [p.name, p.te, p.aliases, p.tags].join(' ').toLowerCase()
  if (s.includes(t)) return true
  return (
    t.length >= 3 &&
    s.split(/[, ]/).some((w) => {
      if (Math.abs(w.length - t.length) > 1) return false
      let a = Array.from({ length: w.length + 1 }, (_, i) => i)
      for (let i = 1; i <= t.length; i++) {
        const b = [i]
        for (let j = 1; j <= w.length; j++)
          b[j] = Math.min(b[j - 1] + 1, a[j] + 1, a[j - 1] + Number(w[j - 1] !== t[i - 1]))
        a = b
      }
      return a[w.length] <= 1
    })
  )
}
export const phone = (s: string) => s.replace(/[ ()-]/g, '').replace(/^\+?91(?=\d{10}$)/, '')
export function csv(rows: unknown[][]) {
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map((v) => {
            const s = String(v ?? '')
            return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n')
  )
}
export const empty: Catalogue = {
  products: [],
  categories: [],
  zones: [],
  coupons: [],
  redirects: {},
  shop: {
    name: 'Karimnagar Fish Shop',
    te: 'కరీంనగర్ చేపల దుకాణం',
    enabled: false,
    languages: ['en', 'te'],
  } as Shop,
}
export async function api<T = Me>(op: string, p: unknown = {}, admin = false): Promise<T> {
  const res = await fetch('/api/' + (admin ? 'admin/' : '') + op, {
    method: op === 'me' ? 'GET' : 'POST',
    body: op === 'me' ? undefined : JSON.stringify(p),
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(18000),
  })
  const body = await res.json()
  if (!res.ok) throw Error(body.code || 'UNAVAILABLE')
  return body.data as T
}
