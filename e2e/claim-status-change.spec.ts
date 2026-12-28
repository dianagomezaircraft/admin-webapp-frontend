import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Unsigned JWT with a far-future exp: the portal only decodes it, the mocked API accepts it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;

const ID = '6f1c2a5e-0000-4000-8000-000000000001';
const NUMBER = 'ARTS-000001';

/** Mocked backend with in-memory claim state: PATCH checks the contract body and appends the event the real backend would create. */
async function mockApi(page: Page) {
  const claim = {
    id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: '2026-12-01T00:00:00.000Z', registration: 'HK-1234',
    location: 'BOG', reporterName: 'Ana Pilot', reporterEmail: 'ana@airline.test', form: { description: 'Bird strike on approach' },
    attachments: [], airline: { id: 'al1', name: 'Test Air', code: 'TA' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
    events: [{ id: 'e1', status: 'open', title: 'Claim received', note: null, internal: false, createdAt: '2026-12-01T10:00:00.000Z' }],
  };
  const patches: unknown[] = [];

  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const authed = req.headers()['authorization'] === `Bearer ${TOKEN}`;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/login' && req.method() === 'POST') {
      return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'arts@arts.test', firstName: 'Ar', lastName: 'Ts', role: 'SUPER_ADMIN' } } });
    }
    if (!authed) return json(401, { message: 'Unauthorized' });
    if (path === `/claims/${NUMBER}` && req.method() === 'GET') return json(200, { success: true, data: claim });
    if (path === `/claims/${ID}/status` && req.method() === 'PATCH') {
      const body = req.postDataJSON();
      patches.push(body);
      if (body.expectedStatus !== claim.status) return json(409, { message: 'Conflict', currentStatus: claim.status });
      claim.status = body.status;
      claim.events.push({ id: `e${claim.events.length + 1}`, status: body.status, title: 'Status changed', note: null, internal: false, createdAt: new Date().toISOString() });
      return json(200, { success: true, data: claim });
    }
    if (path.startsWith('/claims/')) return json(404, { message: 'Not found' });
    return json(200, { success: true, data: [] });
  });
  return { claim, patches };
}

async function logIn(page: Page) {
  await page.locator('input[name="email"]').fill('arts@arts.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('ARTS changes the status after confirming and the history shows it', async ({ page }) => {
  const { patches } = await mockApi(page);
  await page.goto(`/dashboard/claims/${NUMBER}`);
  await logIn(page);
  await expect(page.getByRole('heading', { name: NUMBER })).toBeVisible();

  await page.getByLabel('Status').selectOption('inReview');
  expect(patches).toHaveLength(0); // nothing sent before confirming
  await expect(page.getByRole('dialog')).toContainText('Open');
  await page.getByRole('button', { name: 'Confirm change' }).click();

  await expect(page.getByRole('dialog')).toBeHidden();
  expect(patches).toEqual([{ status: 'inReview', expectedStatus: 'open', note: null }]);
  await expect(page.getByLabel('Status')).toHaveValue('inReview');
  // History: the new event shows "Open → In review" and is the current status.
  await expect(page.getByLabel('changed to')).toBeVisible();
  await expect(page.getByText('Current status')).toBeVisible();
});
