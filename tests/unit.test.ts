import { describe, it, expect } from 'vitest'
import { money, weight, phone, csv, day, search, type Product, type Pack } from '../src/lib/model'
import { actions, edits } from '../src/lib/server/validate'
import { upload } from '../src/lib/server/upload'
import { reports } from '../src/lib/admin'
import type { Dashboard } from '../src/lib/model'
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
    for (const q of ['rohu', 'rohuu', 'రోహు'])
      expect(search({ name: 'Rohu', te: 'రోహు' } as Product, q)).toBe(true)
    for (const q of ['katla', 'బొచ్చ', 'bocha', 'Catla'])
      expect(search({ name: 'Catla', te: 'బొచ్చ చేప', aliases: 'boccha,bocha' } as Product, q)).toBe(true)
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
