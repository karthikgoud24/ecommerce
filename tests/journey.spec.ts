import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { TOTP } from 'otpauth'
import AxeBuilder from '@axe-core/playwright'
import { pool } from '../scripts/cluster.mjs'
const url = 'http://127.0.0.1:5174'
const btn = (p: Page, n: string) => p.getByRole('button', { name: n, exact: true })
async function ready(page: Page, path: string) {
  const res = page.waitForResponse((r) => r.url().endsWith('/api/me'))
  await page.goto(path)
  await res
  await page.waitForTimeout(200)
}
async function scan(page: Page) {
  const a = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect.soft(a.violations.map((x) => [x.id, x.nodes.slice(0, 2).map((n) => n.target)])).toEqual([])
}
async function owner(page: Page) {
  const credentials = JSON.parse(fs.readFileSync('.local/owner.json', 'utf8'))
  await page.goto('/admin/login')
  await page.getByLabel('Email').fill(credentials.email)
  await page.getByLabel('Password').fill(credentials.password)
  await btn(page, 'Continue').click()
  await page.getByLabel('Authenticator code').fill(new TOTP({ secret: credentials.secret }).generate())
  await btn(page, 'Verify').click()
  await expect(page.getByText('Needs attention')).toBeVisible()
}
test('browse, cut, merge, address, ₹280, tracking, reorder, owner and reconciliation', async ({
  page,
  browserName,
  context,
}) => {
  test.skip(browserName !== 'chromium')
  const db = pool()
  await db.query("delete from market.limits where bucket not like 'login%'")
  await db.end()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const phone = '8' + Math.floor(100000000 + Math.random() * 899999999)
  const res = await page.request.get('/product/rohu')
  expect(await res.text()).toContain('₹120')
  await ready(page, '/product/rohu')
  await scan(page)
  await btn(page, 'Switch to dark mode').click()
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
  await scan(page)
  await page.getByRole('button', { name: /Curry cut/ }).click()
  await btn(page, 'More').click()
  await page.getByRole('button', { name: /Add to cart/ }).click()
  await page.getByLabel('Coupon').selectOption('CATCH20')
  await expect(page.getByText('₹280', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: /Checkout/ }).click()
  await page.getByLabel(/Mobile number/).fill('+91 ' + phone)
  await btn(page, 'Send code').click()
  await page.getByLabel('Verification code').fill('000001')
  await btn(page, 'Verify').click()
  await expect(page.getByRole('alert')).toContainText('Incorrect')
  await page.getByLabel('Verification code').fill('246810')
  await btn(page, 'Verify').click()
  await btn(page, '+ Add address').click()
  await page.getByLabel('Recipient').fill('Test customer')
  await page.getByLabel('House / flat').fill('2')
  await page.getByLabel('Street').fill('Test street')
  await page.getByLabel('Locality').fill('Karimnagar')
  await page.getByLabel('PIN code').fill('505001')
  await page.getByLabel(/I confirm the address/).check()
  await btn(page, 'Save').click()
  await btn(page, 'Review order').click()
  await expect(page.getByText('₹280', { exact: true })).toBeVisible()
  await page.reload()
  await expect(btn(page, 'Switch to light mode')).toBeVisible()
  await btn(page, 'Review order').click()
  await expect(page.getByText('₹280', { exact: true })).toBeVisible()
  await page.getByLabel(/I confirm these/).check()
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.locator('h1')).toContainText('Order confirmed')
  const ref = page.url().split('/').pop()!
  await page.locator('main').getByRole('link', { name: 'Receipt', exact: true }).click()
  await expect(page.getByText('₹280', { exact: true })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await page.emulateMedia({ media: 'screen' })
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
  await page.getByRole('button', { name: /Reorder/ }).click()
  await expect(page.locator('.cartLine')).toHaveCount(1)
  await expect(page.locator('.step')).toContainText('2')
  const result = await context.request.post('/api/admin/dashboard', {
    headers: { origin: url },
    data: {},
  })
  expect(result.status()).toBe(403)
  await owner(page)
  await btn(page, 'Switch to light mode').click()
  await page.goto('/admin/orders')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await page.locator('.orderRow').filter({ hasText: ref }).click()
  await expect(page.getByText('₹280', { exact: true })).toBeVisible()
  page.on('dialog', (d) => d.accept())
  for (const action of ['Accepted', 'Preparing', 'Packed', 'Out for delivery', 'Delivered'])
    await btn(page, action).click()
  await expect(page.locator('dialog strong').filter({ hasText: 'Delivered' })).toBeVisible()
  await page.getByLabel('Receipt reference').fill('Local test')
  await btn(page, 'Record payment').click()
  await expect(page.getByText('Balance due ₹0')).toBeVisible()
  await page.getByLabel('Amount in paise').fill('500')
  await btn(page, 'Record refund').click()
  await expect(page.getByText('Refunded ₹5')).toBeVisible()
  await page.goto('/orders/' + ref)
  await expect(page.getByText('Refunded ₹5')).toBeVisible()
  await page.goto('/account')
  await btn(page, 'Sign out everywhere').click()
  await page.waitForURL(url + '/')
  expect(errors).toEqual([])
})
test('admin denied, secure headers, public metadata', async ({ page, request }) => {
  const a = await request.get('/admin', { maxRedirects: 0 })
  expect(a.status()).toBe(303)
  for (const path of ['admin/dashboard', 'admin/transition', 'admin/upload', 'admin/settings']) {
    const d = await request.post('/api/' + path, { headers: { origin: url }, data: {} })
    expect(d.status()).toBe(403)
  }
  expect(
    (
      await request.post('/api/cart', { data: {}, headers: { origin: 'https://invalid.test' } })
    ).status(),
  ).toBe(403)
  const r = await page.goto('/product/rohu')
  expect(r?.headers()['cache-control']).toContain('no-store')
  expect(r?.headers()['x-frame-options']).toEqual('DENY')
  expect(
    JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)[1].offers
      .price,
  ).toEqual('120.00')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN')
  await expect(page.locator('link[hreflang]')).toHaveCount(0)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/product/rohu')
  expect(sitemap).not.toContain('/te/')
  expect((await request.get('/te')).status()).toBe(404)
  expect((await request.get('/missing')).status()).toBe(404)
})
test('public pages, sizes, keyboard and themes', async ({ page, browserName }, info) => {
  const issues: string[] = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || e.text().includes('hydration_mismatch'))
      issues.push(e.text().slice(0, 130))
  })
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(r.url())
  })
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await ready(page, '/')
    await expect(page.locator('html')).toHaveCSS('color-scheme', theme)
    await expect(
      btn(page, theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'),
    ).toBeVisible()
    for (const width of browserName === 'firefox' ? [390] : [320, 360, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 880 })
      await page.screenshot({ path: info.outputPath(theme + '-' + width + '.png') })
      expect.soft(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
    }
    if (browserName !== 'chromium') continue
    await page.setViewportSize({ width: 390, height: 850 })
    await scan(page)
    await page.locator('.filter').click()
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    for (const path of [
      '/shop',
      '/category/freshwater',
      '/search?q=katla',
      '/product/rohu',
      '/product/tiger-prawns',
      '/product/boneless-cubes',
      '/delivery',
      '/about',
      '/contact',
      '/help',
      '/policies',
      '/cart',
      '/login',
      '/account',
      '/orders',
      '/addresses',
      '/profile',
      '/checkout',
      '/favourites',
    ]) {
      await ready(page, path)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(page.locator('body')).not.toContainText(/[\u0c00-\u0c7f]/)
      expect.soft(await page.evaluate(() => document.body.scrollWidth), path).toBeLessThanOrEqual(390)
      await page.screenshot({
        path: info.outputPath(theme + path.replace(/[^a-z]/gi, '_') + '.png'),
      })
    }
  }
  expect(issues).toEqual([])
})
test('theme preference persists across reloads and owner sign-in', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await ready(page, '/')
  const root = page.locator('html')
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('color-scheme', 'light')
  await btn(page, 'Switch to dark mode').press('Enter')
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'dark')
  const other = await context.newPage()
  await other.goto('/admin/login')
  await btn(other, 'Switch to light mode').click()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await other.close()
})
test('admin pages and product operations', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium')
  await owner(page)
  await btn(page, 'Switch to dark mode').click()
  for (const tab of [
    'today',
    'more',
    'categories',
    'customers',
    'stock',
    'settings',
    'promotions',
    'audit',
    'reports',
    'delivery',
    'products',
  ]) {
    await page.goto('/admin/' + tab)
    await expect(page.locator('h1')).toContainText(tab)
    await expect(btn(page, 'Switch to light mode')).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
    expect.soft(await page.evaluate(() => document.body.scrollWidth), tab).toBeLessThanOrEqual(390)
    await page.screenshot({ path: info.outputPath('admin-' + tab + '.png') })
  }
  await btn(page, 'Add fish').click()
  const suffix = Date.now().toString()
  for (const [label, text] of [
    ['Product name', 'Browser fixture'],

    ['URL slug', 'test-' + suffix],
    ['Description', 'Test only'],

    ['SKU', 'fish-' + suffix],
    ['Price in paise', '18000'],
  ])
    await page.getByLabel(label, { exact: true }).fill(text)
  await page.getByLabel('Freshwater', { exact: true }).check()
  await page.getByLabel('Upload photo').setInputFiles('static/demo/0.webp')
  await expect(page.getByLabel('Alt text')).toBeVisible()
  await btn(page, 'Save product').click()
  await expect(page.locator('dialog')).not.toBeVisible()
  await page.goto('/admin/reports')
  const dl = page.waitForEvent('download')
  await btn(page, 'Export report').click()
  expect((await dl).suggestedFilename()).toBe('report.csv')
})

test('address permission states, SMS retry, outside zone, pickup and session expiry', async ({
  page,
  context,
}) => {
  const db = pool()
  try {
    const phone = '9' + String(Math.floor(Math.random() * 899999999) + 100000000)
    await db.query("delete from market.limits where bucket not like 'login%'")
    const post = (op: string, data: unknown) =>
      context.request.post('/api/' + op, { data, headers: { origin: url } })
    const send = { phone, captcha: '', channel: 'whatsapp' }
    expect((await post('send', send)).status()).toBe(200)
    expect((await post('send', send)).status()).toBe(429)
    await db.query("delete from market.limits where bucket like 'delay%'")
    expect((await post('send', { ...send, channel: 'sms' })).status()).toBe(200)
    expect((await post('verify', { code: '246810' })).status()).toBe(200)
    expect((await post('verify', { code: '246810' })).status()).toBe(400)
    const cookie = (await context.cookies()).find((c) => c.name === 'customer')
    expect(cookie?.httpOnly).toBe(true)
    expect(cookie?.sameSite).toBe('Lax')
    await ready(page, '/product/rohu')
    await page.getByRole('button', { name: /Add to cart/ }).click()
    await page.locator('a.primaryBar').click()
    await btn(page, '+ Add address').click()
    const geo = btn(page, 'Use my current location')
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: null }),
    )
    await geo.click()
    await expect(page.getByText(/Location unavailable/)).toBeVisible()
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition: (_: unknown, fail: (o: object) => void) => fail({ code: 1 }) },
      }),
    )
    await geo.click()
    await expect(page.getByText(/Permission denied/)).toBeVisible()
    for (const accuracy of [2000, 20]) {
      await page.evaluate(
        (accuracy) =>
          Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: {
              getCurrentPosition: (ok: (o: object) => void) =>
                ok({ coords: { latitude: 17, longitude: 79, accuracy } }),
            },
          }),
        accuracy,
      )
      await geo.click()
      await expect(page.getByText(String.fromCharCode(177) + accuracy + ' m')).toBeVisible()
    }
    await btn(page, 'Remove pin').click()
    await page.getByLabel('Recipient').fill('Test')
    await page.getByLabel('House / flat').fill('1')
    await page.getByLabel('Street').fill('Local fixture')
    await page.getByLabel('Locality').fill('Unsupported')
    await page.getByLabel('PIN code').fill('505001')
    await page.getByLabel(/I confirm the address/).check()
    await btn(page, 'Save').click()
    await expect(page.getByText(/Outside our delivery area/)).toBeVisible()
    await btn(page, 'Edit').click()
    await page.getByLabel('Locality').fill('Karimnagar')
    await page.getByLabel(/I confirm the address/).check()
    await btn(page, 'Save').click()
    await expect(btn(page, 'Review order')).toBeVisible()
    await btn(page, 'Shop pickup').click()
    await btn(page, 'Review order').click()
    await expect(
      page.getByText(String.fromCharCode(8377) + '120', { exact: true }).first(),
    ).toBeVisible()
    await db.query(
      'update market.sessions set expires=now() where customer=(select id from market.customers where phone=$1)',
      [phone],
    )
    expect((await post('orders', {})).status()).toBe(401)
  } finally {
    await db.end()
  }
})
test('owner lifecycle, settings, zone changes and invalid files', async ({ page, context }) => {
  await owner(page)
  const post = (op: string, data: unknown) =>
    context.request.post('/api/admin/' + op, { data, headers: { origin: url } })
  const get = async () => (await (await post('dashboard', {})).json()).data
  const d = await get(),
    p = d.products.find((x: { slug: string }) => x.slug === 'rohu'),
    z = d.zones[0]
  expect((await post('upload', Buffer.from('<script>bad</script>'))).status()).toBe(400)
  try {
    expect(
      (await post('settings', { ...d.shop, name: 'Fixture Fish Market', phone: '9000000000' })).status(),
    ).toBe(200)
    expect((await post('zone', { ...z, paused: true })).status()).toBe(200)
    expect(
      (
        await post('product', {
          ...p,
          packs: p.packs.map((v: { price: number }) => ({ ...v, price: v.price + 100 })),
        })
      ).status(),
    ).toBe(200)
    await ready(page, '/product/rohu')
    expect(await page.title()).toContain('Fixture Fish Market')
    expect(
      JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)[1].offers
        .price,
    ).toBe('121.00')
    await ready(page, '/contact')
    await expect(page.locator('a[href^="tel:"]')).toHaveAttribute('href', 'tel:+919000000000')
    expect((await get()).zones[0].slots).toEqual([])
    expect(
      (
        await post('batch', {
          product: p.id,
          qty: 100,
          supplier: 'Isolated fixture',
          cost: 100,
          notes: '',
          sell_by: new Date(Date.now() + 86400000).toISOString(),
        })
      ).status(),
    ).toBe(200)
    const b = (await get()).batches[0]
    expect((await post('adjust', { id: b.id, qty: 0, reason: 'Test reconciliation' })).status()).toBe(
      200,
    )
    expect((await get()).batches[0].wasted).toBe(100)
  } finally {
    for (const [action, doc] of [
      ['zone', z],
      ['product', p],
      ['settings', d.shop],
    ])
      expect((await post(action, doc)).status()).toBe(200)
  }
  await post('revoke', {})
  expect((await post('dashboard', {})).status()).toBe(401)
})
