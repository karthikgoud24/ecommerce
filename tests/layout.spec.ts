import { test, expect } from '@playwright/test'

test('filters apply only on submit and keep the chosen pack', async ({ page }) => {
  await page.goto('/shop')
  await page.locator('.filter').click()
  const cut = page.getByRole('combobox', { name: 'Cut', exact: true })
  await cut.selectOption('curry')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.locator('.filter').click()
  await expect(cut).toHaveValue('')
  await cut.selectOption('curry')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page).toHaveURL(/cut=curry/)
  await page.getByText('Rohu', { exact: true }).click()
  await expect(page.getByRole('button', { name: /Curry cut/ })).toHaveAttribute('aria-pressed', 'true')
})

test('cart quantities survive save, move and undo on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const add = async () => {
    await page.goto('/product/rohu')
    await page.getByRole('button', { name: /Add to cart/ }).click()
    await expect(page.locator('.cartLine')).toHaveCount(1)
  }
  await add()
  await page.getByRole('button', { name: 'Save for later' }).click()
  await expect(page.getByText('Your cart is empty.')).toBeVisible()
  await add()
  await page.getByRole('button', { name: 'Move to cart' }).click()
  await expect(page.locator('.step')).toContainText('2')
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(page.locator('.step')).toContainText('2')
  await page.goto('/')
  await expect(page.locator('.stickyCart')).toBeVisible()
  const cart = await page.locator('.stickyCart').boundingBox()
  const nav = await page.locator('.bottom').boundingBox()
  expect(cart!.y + cart!.height).toBeLessThanOrEqual(nav!.y)
  for (const width of [320, 375, 600, 768, 901, 1024, 1280]) {
    await page.setViewportSize({ width, height: 780 })
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.locator('.chips').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})
