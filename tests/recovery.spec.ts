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
  await search.press('ArrowDown')
  await expect(page.locator('.order').first()).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Order #4818' })).toBeVisible()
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
  // A third dispatcher is about to press Enter. The same control must never
  // silently retarget the next failed stop when the other tab recovers #4818.
  const operator = await context.newPage()
  await operator.goto('/')
  await operator.getByRole('button', { name: 'Failed 2', exact: true }).click()
  await operator.getByRole('button', { name: 'Recover', exact: true }).focus()
  const reader = await context.newPage()
  await reader.goto('/')
  await reader.getByRole('button', { name: 'Failed 2', exact: true }).click()
  await reader.getByRole('button', { name: 'Recover', exact: true }).click()
  await reader.getByLabel('Courier instructions').focus()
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
  await expect(operator.getByRole('heading', { name: 'Order #4813' })).toBeVisible()
  await operator.keyboard.press('Enter')
  await expect(operator.getByRole('dialog')).toHaveCount(0)
  await expect(operator.locator('.detail')).toBeFocused()
  await operator.keyboard.press('/')
  await operator.keyboard.press('ArrowDown')
  await capture(operator, 'focus')
  await operator.getByRole('button', { name: 'View #4818' }).click()
  await expect(operator.getByRole('heading', { name: 'Order #4818' })).toBeVisible()
  await expect(operator.getByText('Retry dispatched')).toBeVisible()
  await operator.close()
  await expect(reader.getByLabel('Courier instructions')).toBeFocused()
  await reader.keyboard.press('Escape')
  await expect(reader.locator('.detail')).toBeFocused()
  await expect(reader.getByRole('heading', { name: 'Order #4818' })).toBeVisible()
  await reader.close()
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

// Step the real depot from another session. A retry waiting in the queue has priority.
async function advancePast(page: Page, id: number, stage: string) {
  for (let i = 0; i < 4; i++) {
    const response = await page.request.post('/api/simulation', { data: { action: 'step' } })
    expect(response.status()).toBe(204)
    const orders = await (await page.request.get('/api/orders')).json()
    if (orders.find((o: { id: number }) => o.id === id).stage !== stage) return
  }
  throw new Error('The expected stop did not advance')
}

test('a live status change keeps keyboard focus in the filtered queue', async ({
  page,
  context,
}) => {
  const monitor = await context.newPage()
  await Promise.all([page.goto('/'), monitor.goto('/')])
  for (const tab of [page, monitor]) {
    await tab.getByRole('button', { name: /^En route \d+$/ }).click()
    await tab.getByRole('searchbox').focus()
  }
  await page.getByRole('button', { name: /#4817/ }).focus()
  await advancePast(page, 4817, 'transit')
  const first = page.locator('.order').first()
  await expect(first).toContainText('#4815')
  await expect(first).toBeFocused()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(monitor.locator('.order').first()).toContainText('#4815')
  await expect(monitor.getByRole('searchbox')).toBeFocused()
  await expect(monitor.getByRole('button', { name: 'View #4817' })).toHaveCount(0)
  await accessible(page)
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'View #4817' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.detail')).toBeFocused()
  await expect(page.locator('.detail')).toContainText('Delivery failed')
  await expect(page.getByRole('heading', { name: 'Order #4817' })).toBeVisible()
})

test('the last matching order leaves a working keyboard path back to the queue', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 })
  await page.goto('/')
  await page.getByRole('button', { name: /^Queued \d+$/ }).click()
  const search = page.getByRole('searchbox')
  await search.fill('#4816')
  await search.press('ArrowDown')
  await expect(page.locator('.order')).toBeFocused()
  await advancePast(page, 4816, 'queued')
  await expect(page.getByRole('button', { name: 'Clear filters' })).toBeFocused()
  await expect(search).toHaveValue('#4816')
  await accessible(page)
  await page.keyboard.press('Enter')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(page.locator('.order')).toHaveCount(12)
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
