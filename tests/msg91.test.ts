import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RequestEvent } from '@sveltejs/kit'
import { otp } from '../src/lib/server/auth'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  cookie: vi.fn(),
  cfg: vi.fn(),
  ready: vi.fn(),
}))
vi.mock('../src/lib/server/db', () => ({
  local: false,
  worker: true,
  cfg: mocks.cfg,
  rpc: mocks.rpc,
  cookie: mocks.cookie,
  loginReady: mocks.ready,
  origin: () => 'https://shop.invalid',
  hash: async () => 'fixture-hash',
  random: () => 'fixture-session',
}))
const phone = '9000000000'
const event = {
  getClientAddress: () => '192.0.2.10',
  cookies: { get: () => 'fixture-challenge' },
} as unknown as RequestEvent
const input = { phone, captcha: 'stub', channel: 'sms' }
const transport = vi.fn()
const ok = (message: string) => Response.json({ type: 'success', message })
const captcha = () => Response.json({ success: true, hostname: 'shop.invalid', action: 'login' })
const body = (index: number) => JSON.parse(transport.mock.calls[index][1].body)
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', transport)
  mocks.cfg.mockReturnValue({
    MSG91_WIDGET: 'fixture',
    MSG91_KEY: 'fixture-key',
    TURNSTILE_SECRET: 'fixture',
    SMS_CHANNEL: 'default',
  })
  mocks.ready.mockReturnValue(true)
  mocks.rpc.mockImplementation(async (op: string) =>
    op === 'rate' ? true : op === 'attempt' ? { phone, req: 'fixture-request' } : null,
  )
})
afterEach(() => vi.unstubAllGlobals())
describe('MSG91 widget without network delivery', () => {
  it('sends an Indian mobile number only after the login challenge passes', async () => {
    transport.mockResolvedValueOnce(captcha()).mockResolvedValueOnce(ok('fixture-request'))
    await otp(event, 'send', input)
    expect(transport.mock.calls[1][0]).toBe('https://api.msg91.com/api/v5/widget/sendOtp')
    expect(transport.mock.calls[1][1].headers.authkey).toBe('fixture-key')
    expect(body(1)).toEqual({ widgetId: 'fixture', identifier: '91' + phone })
    expect(mocks.rpc).toHaveBeenCalledWith('sent', { hash: 'fixture-hash', req: 'fixture-request' })
  })
  it.each(['default', '11'])('sends the right retry body for channel %s', async (channel) => {
    mocks.cfg.mockReturnValue({ ...mocks.cfg(), SMS_CHANNEL: channel })
    mocks.rpc.mockResolvedValueOnce(true).mockResolvedValueOnce('fixture-request')
    transport.mockResolvedValueOnce(captcha()).mockResolvedValueOnce(ok('second'))
    await otp(event, 'send', input)
    expect(transport.mock.calls[1][0]).toMatch(/\/retryOtp$/)
    expect(body(1)).toStrictEqual({
      widgetId: 'fixture',
      reqId: 'fixture-request',
      ...(channel === 'default' ? {} : { retryChannel: channel }),
    })
  })
  it.each([null, 'retry-request'])(
    'stops a send or retry over the monthly cap (%s)',
    async (previous) => {
      transport.mockResolvedValueOnce(captcha())
      mocks.rpc.mockResolvedValueOnce(true).mockResolvedValueOnce(previous).mockResolvedValueOnce(false)
      await expect(otp(event, 'send', input)).rejects.toThrow('SMS_LIMIT')
      expect(mocks.rpc).toHaveBeenLastCalledWith('rate', {
        bucket: expect.stringMatching(/^sms-month:\d{4}-\d{2}$/),
        max: 30,
        seconds: 32 * 86400,
      })
      expect(transport).toHaveBeenCalledTimes(1)
      expect(mocks.cookie).not.toHaveBeenCalled()
    },
  )
  it('uses the Indian calendar month at midnight for all visitors', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-31T18:30:00Z'))
    try {
      transport.mockResolvedValueOnce(captcha()).mockResolvedValueOnce(ok('fixture-request'))
      await otp(event, 'send', input)
      expect(mocks.rpc).toHaveBeenCalledWith(
        'rate',
        expect.objectContaining({ bucket: 'sms-month:2027-01' }),
      )
    } finally {
      now.mockRestore()
    }
  })
  it('matches the verified mobile before creating the customer session', async () => {
    transport.mockResolvedValueOnce(ok('fixture-proof')).mockResolvedValueOnce(ok('91' + phone))
    await otp(event, 'verify', { code: '123456' })
    expect(transport.mock.calls[0][0]).toMatch(/\/verifyOtp$/)
    expect(body(0)).toEqual({ widgetId: 'fixture', reqId: 'fixture-request', otp: '123456' })
    expect(transport.mock.calls[1][0]).toMatch(/\/verifyAccessToken$/)
    expect(body(1)).toEqual({ 'access-token': 'fixture-proof' })
    expect(mocks.cookie).toHaveBeenCalledWith(event, 'customer', 'fixture-session', 2592000)
  })
  it('rejects a different verified number without issuing a session', async () => {
    transport.mockResolvedValueOnce(ok('fixture-proof')).mockResolvedValueOnce(ok('919000000001'))
    await expect(otp(event, 'verify', { code: '123456' })).rejects.toThrow('CODE')
    expect(mocks.cookie).not.toHaveBeenCalled()
  })
  it.each([
    [200, 'Invalid Captcha Token.', 'WIDGET_CAPTCHA'],
    [403, 'Invalid Captcha Token.', 'WIDGET_CAPTCHA'],
    [200, 'AuthenticationFailure', 'PROVIDER'],
    [429, 'Too many requests', 'RATE'],
  ] as const)('handles provider rejection %s / %s after Turnstile', async (status, message, code) => {
    transport
      .mockResolvedValueOnce(captcha())
      .mockResolvedValueOnce(Response.json({ type: 'error', message }, { status }))
    await expect(otp(event, 'send', input)).rejects.toThrow(code)
    expect(mocks.rpc.mock.calls.some(([op]) => op === 'sent')).toBe(false)
    expect(mocks.cookie).not.toHaveBeenCalled()
    expect(transport).toHaveBeenCalledTimes(2)
  })
  it('never sends with an invalid bot challenge', async () => {
    transport.mockResolvedValueOnce(Response.json({ success: false }))
    await expect(otp(event, 'send', input)).rejects.toThrow('CAPTCHA')
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it('does not call MSG91 when login is disabled', async () => {
    mocks.ready.mockReturnValue(false)
    await expect(otp(event, 'send', input)).rejects.toThrow('UNAVAILABLE')
    expect(transport).not.toHaveBeenCalled()
  })
})
