import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Unsigned JWT with a far-future exp: the portal only decodes it, the mocked API accepts it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;

const ANA = { id: 'a1', name: 'Ana Agent', email: 'ana@example.com', active: true };
const LUIS = { id: 'a2', name: 'Luis Agent', email: 'luis@example.com', active: false };
const claim = (n: number, status: string, assignedTo: typeof ANA | null) => ({
  id: `c${n}`, number: `IN-2026-00${n}`, type: 'incident', status, lossDate: '2026-12-10T00:00:00.000Z', registration: 'HK-1234', location: 'BOG',
  reporterName: 'Test Pilot', reporterEmail: 'pilot@example.com', form: {}, attachments: [], events: [], airline: { id: 'al1', name: 'Test Air', code: 'TA' },
  assignedTo, createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
});
const CLAIMS = [claim(1, 'open', ANA), claim(2, 'settled', ANA), claim(3, 'open', LUIS), claim(4, 'open', null)];

/** Mocked backend with the PROPOSED `assignedTo` filter; `supportsAgent: false` ignores it, like the API today. */
async function openInbox(page: Page, { role = 'SUPER_ADMIN', supportsAgent = true, path = '/dashboard/claims' } = {}) {
  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const url = new URL(route.request().url());
    const q = (k: string) => url.searchParams.get(k);
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    switch (url.pathname.replace(/^\/api/, '')) {
      case '/auth/login':
        return json({ success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'u@test.test', firstName: 'U', lastName: 'T', role, airlineId: 'al1' } } });
      case '/claims/agents':
        return json({ success: true, data: [LUIS, ANA], count: 2 });
      case '/claims': {
        const agent = supportsAgent ? q('assignedTo') : null;
        const rows = CLAIMS.filter((c) => (!q('status') || c.status === q('status')) && (!agent || (c.assignedTo?.id ?? 'unassigned') === agent));
        const pageSize = Number(q('pageSize'));
        return json({ success: true, data: rows.slice(0, pageSize), count: rows.length, page: 1, pageSize, totalPages: Math.ceil(rows.length / pageSize) });
      }
      default:
        return json({ success: true, data: [] });
    }
  });
  await page.goto('/dashboard/claims');
  await page.locator('input[name="email"]').fill('u@test.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard/);
  await page.goto(path);
  await expect(page.getByText('Report and review claims')).toBeVisible();
}

const numbers = (page: Page) => page.locator('tbody tr td:first-child');

test('ARTS filters by agent, combines it with the status and keeps it after reloading', async ({ page }) => {
  await openInbox(page);
  const filter = page.getByLabel('Assigned agent');
  await expect(numbers(page)).toHaveCount(4);

  await filter.selectOption('Ana Agent');
  await expect(numbers(page)).toHaveText(['IN-2026-001', 'IN-2026-002']);
  await expect(page.getByRole('list', { name: 'Claims by status' }).getByRole('listitem')).toHaveText(['Open1', 'In review0', 'Awaiting you0', 'Settled1', 'Closed0']);

  await page.getByRole('combobox').nth(1).selectOption('open');
  await expect(numbers(page)).toHaveText(['IN-2026-001']);
  await expect(page).toHaveURL(/\?status=open&agent=a1$/);

  await page.reload();
  await expect(numbers(page)).toHaveText(['IN-2026-001']);
  await expect(filter).toHaveValue('a1');

  await filter.selectOption('Unassigned');
  await expect(numbers(page)).toHaveText(['IN-2026-004']);
});

test('with a backend that ignores the filter, no wrong list is shown', async ({ page }) => {
  await openInbox(page, { supportsAgent: false, path: '/dashboard/claims?agent=a1' });
  await expect(page.getByText('Filtering by agent is not available yet.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByLabel('Assigned agent').selectOption('All Agents');
  await expect(numbers(page)).toHaveCount(4);
});

test('an airline user has no agent column or filter', async ({ page }) => {
  await openInbox(page, { role: 'ADMIN', path: '/dashboard/claims?agent=a1' });
  await expect(numbers(page)).toHaveCount(4);
  await expect(page.getByLabel('Assigned agent')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Assigned to' })).toHaveCount(0);
});
