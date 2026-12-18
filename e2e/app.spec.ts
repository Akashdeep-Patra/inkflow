// E2E smoke: the app page loads in a real browser and the shell title shows.
import { expect, test } from '@playwright/test'

test('page loads with the Inkflow shell', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/Inkflow/)
})
