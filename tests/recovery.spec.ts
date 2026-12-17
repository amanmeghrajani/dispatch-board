import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
const pause = async (page: Page, ms = 1600) => {
  if (process.env.RECORD) await page.waitForTimeout(ms)
}
const capture = async (page: Page, name: string) => {
  if (process.env.RECORD) await page.screenshot({ path: 'docs/' + name + '.png', fullPage: true })
}
const accessible = async (page: Page) => {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}
test('search, keyboard selection and narrow layout', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Live feed')).toBeVisible()
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('Old Port')
  await expect(page.locator('.order')).toHaveCount(3)
  await search.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('heading', { name: 'Order #4815' })).toBeVisible()
  await page.keyboard.press('End')
  await expect(page.getByRole('heading', { name: 'Order #4810' })).toBeVisible()
  await search.fill('not an order')
  await page.getByText('Clear filters').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.order').first().click()
  await expect(page.locator('.detail')).toBeFocused()
  await accessible(page)
  await capture(page, 'mobile')
})

test('recover a failed stop while another dispatcher holds a stale form', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.getByText('Live feed')).toBeVisible()
  await accessible(page)
  await capture(page, 'board')
  const peer = await context.newPage()
  await peer.goto('/')
  await peer.getByRole('button', { name: 'Recover', exact: true }).click()
  await peer.getByLabel('Courier instructions').fill('Call from the north gate.')
  await caption(page, 'Two dispatchers open order #4818')
  await pause(page)
  await page.getByRole('button', { name: 'Failed 2', exact: true }).click()
  await expect(page.locator('.order')).toHaveCount(2)
  await pause(page)
  await page.getByRole('button', { name: 'Recover', exact: true }).click()
  await caption(page, '')
  await accessible(page)
  await pause(page, 800)
  await page
    .getByLabel('Courier instructions')
    .pressSequentially('Recipient waiting at the front desk.', {
      delay: process.env.RECORD ? 55 : 0,
    })
  await pause(page)
  await peer.getByText('Confirm recovery').click()
  await expect(peer.getByText('Retry dispatched')).toBeVisible()
  await caption(page, 'Another dispatcher just sent a retry')
  await pause(page, 2000)
  await page.getByText('Confirm recovery').click()
  await expect(page.getByRole('alert')).toContainText('has changed')
  await caption(page, 'The stale action is rejected (HTTP 409)')
  await pause(page, 2800)
  await page.getByText('Review timeline').click()
  await expect(page.getByText('Retry dispatched')).toBeVisible()
  await caption(page, 'One retry, with the original failure preserved')
  await peer.close()
  await pause(page, 2100)
  await page.getByText('Next event').click()
  await expect(page.locator('li').first()).toContainText('Delivered')
  await expect(page.getByText('Delivery failed')).toBeVisible()
  await caption(page, '')
  await capture(page, 'recovered')
  await pause(page, 2500)
})

test('a lost confirmation can be retried without dispatching twice', async ({ page }) => {
  const keys: string[] = []
  const statuses: number[] = []
  await page.route('**/api/orders/4813/recovery', async (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    const response = await route.fetch()
    statuses.push(response.status())
    // PostgreSQL committed and the feed was updated. Drop the HTTP response once.
    if (keys.length === 1) return route.abort('failed')
    await route.fulfill({ response })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /#4813/ }).click()
  await page.getByRole('button', { name: 'Recover', exact: true }).click()
  await page.getByLabel('Courier instructions').fill('Use the courtyard gate.')
  await page.getByText('Confirm recovery').click()
  await expect(page.getByRole('alert')).toContainText('No confirmation')
  await expect(page.getByLabel('Courier instructions')).toBeDisabled()
  await expect(page.getByLabel('Next action')).toBeDisabled()
  await accessible(page)
  await capture(page, 'confirmation')
  await page.setViewportSize({ width: 375, height: 740 })
  await accessible(page)
  await page.getByRole('button', { name: 'Retry same recovery' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.detail')).toBeFocused()
  await expect(page.getByText('Retry dispatched')).toHaveCount(1)
  await expect(page.getByText(/Use the courtyard gate/)).toHaveCount(1)
  expect(statuses).toEqual([204, 204])
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
})

// Only annotate the recorded walkthrough. The board and both requests run unmodified.
async function caption(page: Page, text: string) {
  if (!process.env.RECORD) return
  await page.evaluate((message) => {
    document.querySelector('#walkthrough')?.remove()
    if (!message) return
    const caption = document.createElement('div')
    caption.id = 'walkthrough'
    caption.textContent = message
    caption.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:30px;background:#142339;color:#c0fa70;padding:16px 26px;font:600 21px Inter Variable,sans-serif;border-radius:14px;box-shadow:0 4px 20px #16263c33'
    ;(document.querySelector('dialog[open]') ?? document.body).appendChild(caption)
  }, text)
}
