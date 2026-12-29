import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Delivery status and retry are a PROPOSED contract (not built yet): this mock simulates them. Data is fictitious.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u2', exp: 4102444800 })}.sig`;
const ID = '6f1c2a5e-0000-4000-8000-000000000001';
const NUMBER = 'IN-2026-0147';
const TEXT = 'Please confirm you received the photos.';
const AT = '2026-12-01T10:00:00.000Z';
const REFRESH = { timeout: 20_000 }; // the portal refreshes every 10 s

type Message = { id: string; body: string; status: string; attempts: number; maxAttempts: number; createdAt: string };
const message = (status: string, attempts = 1): Message => ({ id: 'm1', body: TEXT, status, attempts, maxAttempts: 3, createdAt: AT });

/** Every GET answers `gets[0]`, which a test may replace. Returns the request counters. */
async function open(page: Page, gets: Message[]) {
  const claim = {
    id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: null, registration: null, location: null,
    reporterName: 'Carlos Mendoza', reporterEmail: 'carlos@airline.test', form: {}, attachments: [], events: [],
    airline: { id: 'al1', name: 'Test Air', code: 'TA' }, createdAt: AT, updatedAt: AT,
  };
  const calls = { retry: 0 };
  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/login') {
      return json({ success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u2', email: 'carlos@airline.test', firstName: 'Carlos', lastName: 'Mendoza', role: 'ADMIN', airlineId: 'al1' } } });
    }
    if (path === `/claims/${NUMBER}`) return json({ success: true, data: claim });
    if (path === `/claims/${ID}/messages/m1/retry`) {
      calls.retry++;
      return json({ success: true, data: message('sending', 2) });
    }
    if (path === `/claims/${ID}/messages`) return json({ success: true, data: [gets[0]] });
    return json({ success: true, data: [] });
  });

  await page.goto(`/dashboard/claims/${NUMBER}`);
  await page.locator('input[name="email"]').fill('carlos@airline.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  return calls;
}

const row = (page: Page) => page.getByRole('listitem').filter({ hasText: TEXT });
const retryButton = (page: Page) => page.getByRole('button', { name: 'Retry this message' });

test('sent becomes delivered on the next refresh, with no Retry', async ({ page }) => {
  // StrictMode reads twice on mount in dev, so the next state is set only once the first one is on screen.
  const gets = [message('sent')];
  await open(page, gets);
  await expect(row(page).getByText('Sent', { exact: true })).toBeVisible();
  gets[0] = message('delivered');
  await expect(row(page).getByText('Delivered', { exact: true })).toBeVisible(REFRESH);
  await expect(retryButton(page)).toHaveCount(0);
});

test('a failed message is retried, shows Sending and ends delivered', async ({ page }) => {
  const gets = [message('failed')];
  const calls = await open(page, gets);
  await expect(row(page).getByText('Failed', { exact: true })).toBeVisible();
  gets[0] = message('delivered', 2);
  await retryButton(page).click();
  await expect(row(page).getByText('Sending', { exact: true })).toBeVisible();
  await expect(row(page).getByText('Delivered', { exact: true })).toBeVisible(REFRESH);
  await expect(retryButton(page)).toHaveCount(0);
  expect(calls.retry).toBe(1);
});

test('a failed message at the maximum has no Retry', async ({ page }) => {
  await open(page, [message('failed', 3)]);
  await expect(page.getByText('Maximum retries reached. Please contact ARTS.')).toBeVisible();
  await expect(retryButton(page)).toHaveCount(0);
});
