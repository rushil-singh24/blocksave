import { expect, test, type Page } from '@playwright/test'

/** Fails on anything the browser complains about, and on sideways scrolling. */
function watch(page: Page) {
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  return problems
}
const place = (page: Page, name: string) => page.locator('li[id^=area-]', { hasText: name }).first()
const BLOCK = /\/business\/deals\/[0-9a-f-]{36}$/

test('the guided tour tells the whole story, and the ranking learns', async ({ page, browser }) => {
  const problems = watch(page)
  const tour = page.getByRole('complementary', { name: 'Guided tour' })
  const next = () => tour.getByRole('button', { name: 'Next' }).click()

  await page.goto('/')
  await page.getByRole('button', { name: 'Take the guided tour' }).click()
  await expect(place(page, 'Sherbrook')).toContainText(/^3/)
  await page.getByRole('link', { name: 'Open a block around this job' }).click()

  await next()
  await page.locator('label', { hasText: 'Minnesota Street' }).click()
  await expect(page.getByText('22 people will get an alert.')).toBeVisible()
  await page.getByRole('button', { name: 'Open the block' }).click()
  await page.waitForURL(BLOCK)
  const block = page.url()
  await expect(page.locator('main')).toContainText('Booked outside BlockSave')

  await test.step('a shared link opens the same block on a phone, without names', async () => {
    const link = await page.locator('a[href*="/d/"]').first().getAttribute('href')
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    await phone.goto(link!)
    await expect(phone.getByRole('heading', { level: 1 })).toContainText('Sherbrook Street')
    await expect(phone.locator('main')).toContainText('already booked at 1 home nearby')
    expect(await phone.content()).not.toMatch(/Joan|Whitfield/)
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      0,
    )
  })

  await next()
  await tour.getByRole('link', { name: 'See the messages' }).click()
  await expect(page.locator('main')).toContainText('Crew Nearby')
  expect(await page.locator('main').innerText()).not.toContain('Joan')

  await next()
  await tour.getByRole('button', { name: 'Switch to Dev' }).click()
  await page.getByRole('link', { name: 'See this block' }).click()
  await page.getByRole('button', { name: /^Join for/ }).click()
  await expect(page.locator('main')).toContainText('2 homes booked')

  await next()
  await tour.getByRole('button', { name: 'Switch to Maria' }).click()
  await page.waitForURL('**/business')
  await tour.getByRole('link', { name: 'Your blocks' }).click()
  await page.waitForURL('**/business/deals')
  await page.locator('main a', { hasText: 'Sherbrook' }).first().click()
  await page.waitForURL(block)
  await page.getByRole('button', { name: 'Simulate neighbors' }).click()
  await expect(page.locator('main')).toContainText('5 neighbors who joined')
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await page.getByRole('button', { name: 'Advance to cutoff' }).click()
  await expect(page.getByText('Confirmed block').first()).toBeVisible()

  await next()
  await page.getByRole('link', { name: 'Route', exact: true }).click()
  await page.waitForURL('**/route')
  for (const box of await page.locator('main input[type=checkbox]').all()) await box.check()
  await page.getByRole('button', { name: /Mark homes served/ }).click()
  await expect(page.locator('main')).toContainText(/completed/i)

  await next()
  await tour.getByRole('link', { name: 'Calendar' }).click()
  await page.getByRole('button', { name: 'Refresh responses' }).click()
  await expect(page.locator('main')).toContainText('is now number 2')
  await expect(place(page, 'Sherbrook')).toContainText(/^2/)

  await next()
  await tour.getByRole('link', { name: 'Dashboard' }).click()
  await expect(page.locator('main')).toContainText('Joan Whitfield')
  expect(problems).toEqual([])
})

test('visitors are separate, but a shared link lets a neighbor join', async ({ page, browser }) => {
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Try as Maria' }).click()
  await page.getByRole('link', { name: 'Open a block around this job' }).click()
  await page.getByRole('button', { name: 'Open the block' }).click()
  await page.waitForURL(BLOCK)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto((await page.locator('a[href*="/d/"]').first().getAttribute('href'))!)
  await expect(phone.getByText('For this demo, type 9001 Sherbrook Street.')).toBeVisible()
  await phone.locator('[name=name]').fill('Priya Nair')
  await phone.locator('[name=email]').fill('priya@example.test')
  await phone.locator('[name=address]').fill('9001 Sherbrook Street')
  await phone.getByRole('button', { name: /^Join for/ }).click()
  await expect(phone.locator('main')).toContainText('2 homes booked')
  await page.reload()
  await expect(page.locator('main')).toContainText('Priya Nair')

  const other = await (await browser.newContext()).newPage()
  await other.goto('/sign-in')
  await other.getByRole('button', { name: 'Try as Maria' }).click()
  await expect(place(other, 'Sherbrook')).toBeVisible()
  expect((await other.goto(page.url()))!.status()).toBe(404)
})

test('signing up on a phone never ticks the consent box for you', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const problems = watch(page)
  await page.goto('/signup')
  await page.getByRole('button', { name: 'Fill in an example' }).click()
  const consent = page.locator('[name=wantsAlerts]')
  await expect(page.locator('[name=name]')).not.toHaveValue('')
  await expect(consent).not.toBeChecked()
  await consent.check()
  await page.getByRole('button', { name: 'Sign up' }).click()
  await page.waitForURL('**/home**')
  await page.goto('/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(problems).toEqual([])
})

test('a business can type its own service', async ({ page }) => {
  await page.goto('/start')
  await page.getByRole('button', { name: 'Fill in an example' }).click()
  await page.locator('select[name=service]').selectOption('other')
  await page.locator('[name=customService]').fill('Piano tuning')
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL('**/business**')
  await page.goto('/business/settings')
  await expect(page.locator('[name=customService]')).toHaveValue('Piano tuning')
})

test('the home page example shows the same prices as the demo', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('at $189. Add a neighbor and both homes pay $146')).toBeVisible()
})

test('after stopping all emails, ticking the box is not enough to start them again', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Try as Dev' }).click()
  await page.waitForURL('**/home**')
  await page.goto('/home/preferences')
  await page.getByRole('button', { name: 'Stop all emails' }).click()
  await page.locator('[name=wantsAlerts]').check()
  await page.getByRole('button', { name: 'Turn alerts on' }).click()
  await expect(page.locator('main')).toContainText('Check your inbox to turn alerts on')
  await page.getByRole('button', { name: 'Confirm as if from the inbox' }).click()
  await expect(page.locator('main')).toContainText('Alerts are on.')
  expect(problems).toEqual([])
})

test('behind a secure proxy like Render’s, a button changes the page without a full reload', async ({
  page,
}) => {
  await page.route(
    (url) => url.port === '3199',
    (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-proto': 'https' } }),
  )
  await page.goto('/sign-in')
  await page.evaluate(() => {
    document.documentElement.dataset.kept = 'yes'
  })
  await page.getByRole('button', { name: 'Try as Maria' }).click()
  await expect(place(page, 'Sherbrook')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-kept', 'yes')
})

test('joining works even when the button is pressed before the page has finished loading', async ({
  page,
  browser,
}) => {
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Try as Maria' }).click()
  await page.getByRole('link', { name: 'Open a block around this job' }).click()
  await page.getByRole('button', { name: 'Open the block' }).click()
  await page.waitForURL(BLOCK)
  const link = (await page.locator('a[href*="/d/"]').first().getAttribute('href'))!

  // Without JavaScript the browser sends the form by itself, as it does while a slow page is still loading.
  const early = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  await early.goto(link)
  await expect(early.locator('meta[name=referrer]')).toHaveAttribute('content', 'same-origin') // Other sites must never see a private link.
  await early.locator('[name=name]').fill('Priya Nair')
  await early.locator('[name=email]').fill('priya@example.test')
  await early.locator('[name=address]').fill('9001 Sherbrook Street')
  await early.getByRole('button', { name: /^Join for/ }).click()
  await expect(early.locator('main')).toContainText('2 homes booked')
})
