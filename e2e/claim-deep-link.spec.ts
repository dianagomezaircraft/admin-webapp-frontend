import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Unsigned JWT with a far-future exp: the portal only decodes it (useTokenRefresh), the mocked API accepts it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;

const CLAIM = {
  id: '6f1c2a5e-0000-4000-8000-000000000001',
  number: 'ARTS-000001',
  type: 'incident',
  status: 'open',
  lossDate: '2026-12-01T00:00:00.000Z',
  registration: 'HK-1234',
  location: 'BOG',
  reporterName: 'Ana Pilot',
  reporterEmail: 'ana@airline.test',
  form: { location: 'Bogota El Dorado', description: 'Bird strike on approach' },
  attachments: [],
  events: [],
  airline: { id: 'al1', name: 'Test Air', code: 'TA' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

/** Mocked backend: login always succeeds; claim endpoints require the bearer token like the real API. */
async function mockApi(page: Page) {
  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const authed = req.headers()['authorization'] === `Bearer ${TOKEN}`;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/login' && req.method() === 'POST') {
      return json(200, {
        success: true,
        data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'arts@arts.test', firstName: 'Ar', lastName: 'Ts', role: 'SUPER_ADMIN' } },
      });
    }
    if (!authed) return json(401, { message: 'Unauthorized' });
    if (path === `/claims/${CLAIM.number}`) return json(200, { success: true, data: CLAIM });
    if (path.startsWith('/claims/')) return json(404, { message: 'Not found' });
    return json(200, { success: true, data: [] }); // other dashboard calls: empty
  });
}

async function logIn(page: Page) {
  await page.locator('input[name="email"]').fill('arts@arts.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('email link → login → claim detail', async ({ page }) => {
  await mockApi(page);

  // The link in the email, opened in a browser with no session.
  await page.goto(`/dashboard/claims/${CLAIM.number}`);
  await expect(page).toHaveURL(`/auth/login?returnUrl=${encodeURIComponent(`/dashboard/claims/${CLAIM.number}`)}`);

  await logIn(page);

  await expect(page).toHaveURL(`/dashboard/claims/${CLAIM.number}`);
  await expect(page.getByRole('heading', { name: CLAIM.number })).toBeVisible();
  await expect(page.getByText('Bird strike on approach')).toBeVisible();
  await expect(page.getByText('No attachments')).toBeVisible();
});

test('external returnUrl is ignored → portal start', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/auth/login?returnUrl=${encodeURIComponent('https://otro-sitio.com')}`);
  await logIn(page);
  await expect(page).toHaveURL('/dashboard');
});
