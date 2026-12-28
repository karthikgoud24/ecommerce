import { describe, it, expect } from 'vitest'
import { createHmac, randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { signed, configuration, recordPayment, type Sale } from '../src/lib/server/gateway'
import { money, weight, phone, csv, day, search, type Product, type Pack } from '../src/lib/model'
import { actions, edits } from '../src/lib/server/validate'
import { upload } from '../src/lib/server/upload'
import { fish, reports } from '../src/lib/admin'
import type { Dashboard } from '../src/lib/model'
describe('online payment safeguards', () => {
  it('fails closed without credentials and authenticates the exact body', () => {
    expect(configuration({}, false)).toBeNull()
    const secret = randomBytes(32).toString('hex')
    const body = Buffer.from('{"event":"payment.captured"}')
    const signature = createHmac('sha256', secret).update(body).digest('hex')
    expect(signed(body, signature, secret)).toBe(true)
    expect(signed(body + ' ', signature, secret)).toBe(false)
    expect(signed(body, 'invalid', secret)).toBe(false)
  })

  it('rejects mismatches and records a simulated capture once despite retries', async () => {
    const statements: string[] = []
    const client = {
      async query(sql: string) {
        statements.push(sql)
        return { rowCount: 1 }
      },
    } as unknown as PoolClient
    const order = { gateway_id: 'order_A', total: 28000, paid: 0, status: 'placed' } as Sale
    const payment = {
      id: 'pay_A',
      order_id: 'order_A',
      currency: 'INR',
      method: 'upi',
      status: 'captured',
      amount: 28000,
      captured: true,
      created_at: 1,
    }
    for (const invalid of [
      { amount: 1 },
      { currency: 'USD' },
      { order_id: 'order_B' },
      { captured: false },
      { status: 'authorized' },
    ]) {
      await expect(recordPayment(client, order, { ...payment, ...invalid })).rejects.toThrow()
    }
    expect(statements).toHaveLength(0)
    await recordPayment(client, order, { ...payment, status: 'authorized', captured: false })
    expect(order.paid).toBe(0)
    await recordPayment(client, order, payment)
    await recordPayment(client, order, payment)
    await recordPayment(client, order, { ...payment, status: 'failed', captured: false })
    expect(order.paid).toBe(28000)
    expect(statements.filter((s) => s.startsWith('insert into market.payments'))).toHaveLength(1)
  })
})
describe('business rules', () => {
  it('normalises pasted Indian mobile numbers', () => {
    expect(phone('+91 (98765) 43210')).toBe('9876543210')
    expect(phone('919876543210')).toBe('9876543210')
    expect(phone('9123456789')).toBe('9123456789')
  })
  it('displays exact paise and Indian grouping', () => {
    expect(money(12345678)).toBe('₹1,23,456.78')
    expect(money(10)).toBe('₹0.10')
    expect(money(28000)).toBe('₹280')
  })
  it('uses local business midnight', () => {
    expect(day(new Date('2026-05-01T18:30:00Z'))).toBe('2026-05-02')
    expect(day(new Date('2026-05-01T18:29:59Z'))).toBe('2026-05-01')
  })
  it('distinguishes pieces and grams', () => {
    expect(weight({ basis: 'piece', weight: 2 } as Pack)).toBe('2 Piece')
    expect(weight({ basis: 'net', weight: 500 } as Pack)).toBe('500 g')
  })
  it('escapes formula injection including whitespace', () =>
    expect(csv([[' =A1', 'normal', '"x"', '@a']])).toContain(`"' =A1","normal","""x""","'@a"`))
  it('matches aliases and small typos', () => {
    for (const q of ['rohu', 'rohuu']) expect(search({ name: 'Rohu' } as Product, q)).toBe(true)
    for (const q of ['katla', 'bocha', 'Catla'])
      expect(search({ name: 'Catla', aliases: 'boccha,bocha' } as Product, q)).toBe(true)
  })
  it('rejects fractional, negative or oversized quantities', () => {
    for (const n of [1.2, -1, 0, 21])
      expect(actions.cart.safeParse({ items: { [crypto.randomUUID()]: n }, saved: {} }).success).toBe(
        false,
      )
  })
  it('rejects malicious uploads', async () => {
    await expect(upload(new Uint8Array(2048).buffer)).rejects.toThrow('IMAGE')
  })
  it('requires fields for owner changes', () => {
    expect(edits.product.safeParse({ name: 'x' }).success).toBe(false)
    expect(edits.transition.safeParse({ status: 'delivered' }).success).toBe(false)
  })
  it('retains photo credits on import and requires a category and photo to publish', () => {
    const src = '/uploads/' + crypto.randomUUID() + '.webp'
    const product = {
      ...fish(),
      name: 'Rohu',
      slug: 'rohu',
      description: 'Bone-in curry cut',
      state: 'published',
      categories: ['fish'],
      packs: [{ ...fish().packs[0], sku: 'ROHU-500', price: 14000 }],
      photos: [{ src, alt: 'Whole rohu' }],
      photoCredits: [{ src, author: 'Photographer', commonsFile: 'Rohu.jpg', license: 'by-sa' }],
    }
    expect(edits.import.parse({ products: [product] })).toMatchObject({ products: [product] })
    expect(edits.product.safeParse({ ...product, categories: [] }).success).toBe(false)
    expect(edits.product.safeParse({ ...product, photos: [] }).success).toBe(false)
    expect(edits.product.safeParse({ ...product, state: 'draft', photos: [] }).success).toBe(true)
  })
  it('reports payments by collection day and net fees', () => {
    const d = {
      orders: [
        {
          created: '2026-06-06T19:00:00Z',
          snapshot: { items: [], delivery: 3000 },
          paid: 28000,
          total: 28000,
          payments: [{ amount: 28000, created: '2026-06-07T19:00:00Z', method: 'upi' }],
          refunds: [],
        },
      ],
      ledger: [],
      batches: [],
    } as unknown as Dashboard
    const a = reports(d, '2026-06-07', '2026-06-07'),
      b = reports(d, '2026-06-08', '2026-06-08')
    expect(a.metrics.Booked).toBe(28000)
    expect(a.metrics.Delivery).toBe(3000)
    expect(a.metrics.UPI).toBe(0)
    expect(b.metrics.UPI).toBe(28000)
  })
})
