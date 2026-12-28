import { expect, test } from '@playwright/test'

async function dismissWelcome(page: import('@playwright/test').Page) {
  // The app shows a one-time welcome dialog on a fresh profile.
  const dialog = page.getByText('Welcome to Inkflow')
  try {
    await dialog.waitFor({ state: 'visible', timeout: 2000 })
    await page.getByRole('button', { name: 'Close' }).click()
    await page.waitForTimeout(300)
  } catch {
    // dialog not shown
  }
}

test('home page shows the Inkflow shell', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/Inkflow/)
})

test('home page has the main navigation and actions', async ({ page }) => {
  await page.goto('/')
  await dismissWelcome(page)
  await expect(page.getByRole('button', { name: 'All scenes' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Favorites' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Shapes' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New scene' }).first()).toBeVisible()
  await expect(page.getByPlaceholder('Search scenes…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Toggle dark mode' })).toBeVisible()
})

test('static assets load with status 200', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const hrefs = await page.$$eval('link[rel="stylesheet"]', (els) => els.map((e) => (e as HTMLLinkElement).href))
  expect(hrefs).not.toHaveLength(0)
  for (const href of hrefs) {
    const response = await page.request.get(href)
    expect(response.status()).toBe(200)
  }
})

test('clicking New scene opens a scene page', async ({ page }) => {
  await page.goto('/')
  await dismissWelcome(page)
  await page.getByRole('button', { name: 'New scene' }).first().click()
  await page.waitForURL(/\/scene\//)
})

test('scene page shows the toolbar, tools, and properties', async ({ page }) => {
  await page.goto('/')
  await dismissWelcome(page)
  await page.getByRole('button', { name: 'New scene' }).first().click()
  await page.waitForURL(/\/scene\//)
  // Toolbar tool buttons.
  for (const name of ['Hand', 'Selection', 'Rectangle', 'Diamond', 'Ellipse', 'Arrow', 'Line', 'Draw', 'Text', 'Eraser', 'Insert image', 'Frame tool']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Font family' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Redo' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lock scene' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save to library' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Share scene' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible()
  // Zoom controls.
  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Zoom level/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Toggle minimap' })).toBeVisible()
  // Export and save actions.
  await expect(page.getByRole('button', { name: 'Export PNG' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export SVG' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export slides as PDF' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save to file' })).toBeVisible()
  // Properties panel.
  await expect(page.getByText('CANVAS BACKGROUND')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Show grid' })).toBeVisible()
})
