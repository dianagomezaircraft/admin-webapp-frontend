import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Unsigned JWT with a far-future exp: the portal only decodes it, the mocked API accepts it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;

const AIRLINES = [{ id: 'al1', name: 'Test Air', code: 'TA' }, { id: 'al2', name: 'Demo Jet', code: 'DJ' }];
const claim = (n: number, status: string, airline: number, day: string) => ({
  id: `c${n}`, number: `IN-2026-00${n}`, type: 'incident', status, lossDate: `2026-12-${day}T00:00:00.000Z`, registration: 'HK-1234', location: 'BOG',
  reporterName: 'Ana Pilot', reporterEmail: 'ana@airline.test', form: {}, attachments: [], events: [], airline: AIRLINES[airline],
  createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
});
const CLAIMS = [
  claim(1, 'open', 0, '01'), claim(2, 'open', 0, '10'), claim(3, 'open', 1, '10'), claim(4, 'settled', 0, '10'), claim(5, 'settled', 1, '20'),
];

/** Mocked backend that filters like the real one. Returns the counter requests it received. */
async function mockApi(page: Page, role: string) {
  const counterRequests: string[] = [];
  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, '');
    const q = (k: string) => url.searchParams.get(k);
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/login') {
      return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'u@test.test', firstName: 'U', lastName: 'T', role, airlineId: 'al1' } } });
    }
    if (path === '/airlines') return json(200, { success: true, data: AIRLINES });
    if (path === '/claims') {
      const pageSize = Number(q('pageSize'));
      if (pageSize === 1) counterRequests.push(url.search);
      const rows = CLAIMS.filter((c) => (!q('status') || c.status === q('status')) && (!q('airlineId') || c.airline.id === q('airlineId'))
        && (!q('dateFrom') || c.lossDate.slice(0, 10) >= q('dateFrom')!) && (!q('dateTo') || c.lossDate.slice(0, 10) <= q('dateTo')!));
      return json(200, { success: true, data: rows.slice(0, pageSize), count: rows.length, page: 1, pageSize, totalPages: Math.ceil(rows.length / pageSize) });
    }
    return json(200, { success: true, data: [] });
  });
  return counterRequests;
}

async function openInbox(page: Page) {
  await page.goto('/dashboard/claims');
  await page.locator('input[name="email"]').fill('u@test.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard/);
  if (!page.url().includes('/dashboard/claims')) await page.goto('/dashboard/claims');
  await expect(page.getByText('Report and review claims')).toBeVisible();
}

test('ARTS sees totals that match the list and follow the airline and date filters', async ({ page }) => {
  await mockApi(page, 'SUPER_ADMIN');
  await openInbox(page);
  const cards = page.getByRole('list', { name: 'Claims by status' }).getByRole('listitem');
  await expect(cards).toHaveText(['Open3', 'In review0', 'Awaiting you0', 'Settled2', 'Closed0']);
  await expect(page.getByText('5 claims — Page 1 of 1')).toBeVisible();

  await page.getByRole('combobox').nth(2).selectOption('TA');
  await expect(cards).toHaveText(['Open2', 'In review0', 'Awaiting you0', 'Settled1', 'Closed0']);
  await expect(page.getByText('3 claims — Page 1 of 1')).toBeVisible();

  await page.getByLabel('Incident date from').fill('2026-12-05');
  await expect(cards).toHaveText(['Open1', 'In review0', 'Awaiting you0', 'Settled1', 'Closed0']);
});

test('an airline user neither sees nor requests the counters', async ({ page }) => {
  const counterRequests = await mockApi(page, 'ADMIN');
  await openInbox(page);
  await expect(page.getByText('5 claims — Page 1 of 1')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Claims by status' })).toHaveCount(0);
  expect(counterRequests).toEqual([]);
});
