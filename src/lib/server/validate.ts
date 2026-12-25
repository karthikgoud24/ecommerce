import { z } from 'zod'
import { phone } from '../model'
import { cfg, local, loginReady, rpc } from './db'
import type { Catalogue } from '../model'
const id = z.uuid(),
  text = z.string().trim().max(180),
  str = text.min(1),
  long = z.string().max(3500),
  int = z.int().min(0).max(10000000),
  amount = int.positive(),
  tel = z
    .string()
    .transform(phone)
    .pipe(z.string().regex(/^[6-9]\d{9}$/)),
  bool = z.boolean(),
  ref = z.string().regex(/^K\d+$/),
  bag = z.record(id, z.int().min(1).max(20)).refine((x) => Object.keys(x).length <= 30),
  payment = z.enum(['cash', 'upi']),
  date = z.iso.datetime({ offset: true }),
  slug = z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(90),
  pin = z.string().regex(/^\d{6}$/)
const query = z.object({
  offset: int.optional(),
  ref: ref.optional(),
  start: date.optional(),
  end: date.optional(),
})
const buy = z.object({
  key: id,
  zone: id,
  address: id.optional(),
  slot: date,
  phone: tel,
  name: str,
  payment,
  coupon: text,
  notes: text,
  items: bag,
  quote: text.optional(),
})
export const actions: Record<string, z.ZodType> = {
  me: z.object({}),
  everywhere: z.object({}),
  profile: z.object({ name: str }),
  address: z
    .object({
      id: id.optional(),
      name: str,
      phone: tel,
      label: z.enum(['Home', 'Work', 'Other']),
      house: str,
      street: str,
      locality: str,
      landmark: text,
      city: str,
      state: str,
      pin,
      notes: text,
      primary: bool,
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
      accuracy: z.number().positive().optional(),
    })
    .refine((a) =>
      a.lat === undefined ? a.lng === undefined : a.lng !== undefined && a.accuracy !== undefined,
    ),
  delete: z.object({ id }),
  favourite: z.object({ id, on: bool }),
  merge: z.object({ id, items: bag, saved: bag }),
  cart: z.object({ items: bag, saved: bag }),
  quote: buy,
  place: buy,
  result: z.object({ key: id }),
  orders: query,
  cancel: z.object({ key: id, ref, status: z.literal('cancelled'), reason: str }),
  ticket: z.object({ ref: ref.optional(), kind: str, body: long.min(1) }),
  review: z.object({ ref, product: id, rating: z.int().min(1).max(5), body: long.min(1) }),
}
const image = text.refine(
  (v) =>
    !v ||
    (local && /^\/(demo|uploads)\/[\w-]+\.webp$/.test(v)) ||
    (!!cfg().SUPABASE_URL &&
      v.startsWith(cfg().SUPABASE_URL + '/storage/v1/object/public/catalogue/') &&
      /\/[\da-f-]{36}\.webp$/.test(v)),
)
const schedule = {
  from: z.union([date, z.literal('')]).optional(),
  until: z.union([date, z.literal('')]).optional(),
  state: z.enum(['published', 'draft', 'archived']),
}
const product = z
  .object({
    ...schedule,
    id: id.optional(),
    slug,
    name: str,
    te: str,
    aliases: text,
    description: long.min(1),
    descriptionTe: long.min(1),
    source: text.optional(),
    tags: text.optional(),
    seo: text.optional(),
    rank: int,
    sold: bool,
    featured: bool,
    categories: z.array(slug).min(1),
    photos: z.array(z.object({ src: image.refine(Boolean), alt: str })).max(8),
    packs: z
      .array(
        z.object({
          id: id.optional(),
          sku: str,
          basis: z.enum(['gross', 'net', 'piece']),
          weight: amount,
          raw: amount,
          price: amount,
          fee: int,
          cut: z.enum(['whole', 'curry', 'fry', 'cleaned', 'boneless']),
          details: text,
          yield_g: amount.nullable(),
        }),
      )
      .min(1)
      .max(40),
  })
  .refine((p) => p.state !== 'published' || p.photos.length > 0)
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const edits: Record<string, z.ZodType> = {
  dashboard: query.extend({ report: bool.optional() }),
  revoke: z.object({}),
  product,
  import: z.object({ products: z.array(product).min(1).max(80) }),
  category: z.object({
    id: slug,
    name: str,
    te: str,
    rank: int,
    description: long.optional(),
    descriptionTe: long.optional(),
  }),
  batch: z.object({
    product: id,
    received: date.optional(),
    sell_by: date,
    qty: amount,
    cost: int.nullable(),
    supplier: str,
    notes: text,
  }),
  adjust: z.object({ id, qty: int, reason: str }),
  assign: z.object({ ref, driver: text, internal: long }),
  resolve: z.object({ id, resolution: str }),
  transition: z
    .object({
      key: id,
      ref,
      status: z.enum([
        'accepted',
        'rejected',
        'preparing',
        'packed',
        'out',
        'ready',
        'collected',
        'delivered',
        'failed',
        'cancelled',
        'payment',
        'refund',
      ]),
      reason: text,
      amount: amount.optional(),
      method: payment.optional(),
    })
    .refine((v) => !['payment', 'refund'].includes(v.status) || !!v.method),
  zone: z
    .object({
      id: id.optional(),
      name: str,
      pin: z.union([pin, z.literal('')]),
      pickup: bool,
      priority: int,
      fee: int,
      minimum: int,
      free: int,
      paused: bool,
      capacity: amount,
      lead: int,
      cutoff: clock,
      times: z.array(clock).min(1).max(48),
      days: z.array(z.string().regex(/^[0-6]$/)).min(1),
      closed: z.array(z.iso.date()),
      radius: int,
    })
    .refine((x) => (x.pickup || x.pin.length === 6) && new Set(x.times).size === x.times.length),
  coupon: z
    .object({
      ...schedule,
      code: z.string().regex(/^[A-Z0-9_-]{2,30}$/),
      type: z.enum(['flat', 'percent', 'delivery']),
      amount: int,
      cap: int,
      minimum: int,
      products: z.array(id),
      limit: amount,
      per: amount,
    })
    .refine((x) => x.type !== 'percent' || x.amount <= 10000),
  settings: z
    .object({
      name: str,
      te: str,
      phone: z.union([tel, z.literal('')]).optional(),
      location: text.optional(),
      hours: text.optional(),
      hoursTe: text.optional(),
      gst: text.optional(),
      licence: text.optional(),
      logo: image.optional(),
      hero: image.optional(),
      announcement: text.optional(),
      announcementTe: text.optional(),
      about: long.optional(),
      aboutTe: long.optional(),
      policy: long.optional(),
      policyTe: long.optional(),
      faq: long.optional(),
      faqTe: long.optional(),
      seo: text.optional(),
      daily: z.int().min(1).max(500),
      threshold: int,
      payments: z.array(payment),
      languages: z.array(z.enum(['en', 'te'])).min(1),
      tax: int.max(10000),
      enabled: bool,
      verified: bool.optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .superRefine(async (s, ctx) => {
      if (!s.enabled || local) return
      const d = await rpc<Catalogue>('catalogue')
      if (
        !loginReady() ||
        !s.verified ||
        !s.phone ||
        !s.location ||
        !s.hours ||
        !s.hoursTe ||
        !s.about ||
        !s.aboutTe ||
        !s.faq ||
        !s.faqTe ||
        !s.policy ||
        !s.policyTe ||
        !s.payments.length ||
        !d.products.some((p) => p.stock > 0 && !p.sold) ||
        !d.zones.some((z) => z.slots.length)
      )
        ctx.addIssue({ code: 'custom', message: 'Setup incomplete' })
    }),
}
