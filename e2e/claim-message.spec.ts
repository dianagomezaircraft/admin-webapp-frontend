import { expect, test } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// POST /claims/:id/messages is a PROPOSED contract (not built yet): this mock simulates it. Data is fictitious.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u2', exp: 4102444800 })}.sig`;
const ID = '6f1c2a5e-0000-4000-8000-000000000001';
const NUMBER = 'IN-2026-0147';
const TEXT = 'Please confirm you received the photos.';

test('a lost response and Retry, then a double click: one logical message each', async ({ page }) => {
  const claim = {
    id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: null, registration: null, location: null,
    reporterName: 'Carlos Mendoza', reporterEmail: 'carlos@airline.test', form: {}, attachments: [], events: [],
    airline: { id: 'al1', name: 'Test Air', code: 'TA' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const requests: string[] = []; // one Idempotency-Key per HTTP request
  const stored = new Map<string, object>(); // key -> message, as the server should do

  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/login') {
      return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u2', email: 'carlos@airline.test', firstName: 'Carlos', lastName: 'Mendoza', role: 'ADMIN', airlineId: 'al1' } } });
    }
    if (path === `/claims/${NUMBER}`) return json(200, { success: true, data: claim });
    if (path === `/claims/${ID}/messages` && req.method() === 'POST') {
      const key = req.headers()['idempotency-key'];
      requests.push(key);
      if (!stored.has(key)) stored.set(key, { id: `m${stored.size + 1}`, body: req.postDataJSON().body, status: 'sent', createdAt: new Date().toISOString() });
      if (requests.length === 1) return route.abort('failed'); // saved, but the response is lost
      return json(200, { success: true, data: stored.get(key) });
    }
    return json(200, { success: true, data: [] });
  });

  await page.goto(`/dashboard/claims/${NUMBER}`);
  await page.locator('input[name="email"]').fill('carlos@airline.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();

  const box = page.getByLabel('Message', { exact: true });
  await box.fill(TEXT);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('We could not send your message. Try again.')).toBeVisible();
  await expect(box).toHaveValue(TEXT);

  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Message sent to ARTS')).toBeVisible();
  await expect(box).toHaveValue('');
  expect(requests[1]).toBe(requests[0]);
  expect(stored.size).toBe(1);

  await box.fill(TEXT);
  await page.getByRole('button', { name: 'Send message' }).dblclick();
  await expect(page.getByRole('listitem').filter({ hasText: TEXT })).toHaveCount(2);
  expect(requests).toHaveLength(3); // the double click sent once
  expect(stored.size).toBe(2);
});
