import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// Unsigned JWT with a far-future exp: the portal only decodes it, the mocked API accepts it.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;

const ID = '6f1c2a5e-0000-4000-8000-000000000001';
const NUMBER = 'IN-2026-001';
const CLAIM = {
  id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: '2026-12-01T00:00:00.000Z', registration: 'HK-1234', location: 'BOG',
  reporterName: 'Ana Pilot', reporterEmail: 'ana@airline.test', form: {}, attachments: [], events: [],
  airline: { id: 'al1', name: 'Test Air', code: 'TA' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
};

/** Mocked backend. `messages` can grow during the test, like a reply arriving by email. */
async function mockApi(page: Page, role: string) {
  const messages = [
    { id: 'm2', direction: 'inbound', senderEmail: 'agent@arts.test', body: 'Thanks, I will review it.', createdAt: '2026-12-27T16:42:00.000Z' },
    { id: 'm1', direction: 'outbound', senderEmail: 'ana@airline.test', body: 'Here are the photos.', createdAt: '2026-12-27T14:10:00.000Z' },
  ];
  const requested: string[] = [];
  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    requested.push(path);
    if (path === '/auth/login' && req.method() === 'POST') {
      return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'u@test.test', firstName: 'U', lastName: 'T', role, airlineId: 'al1' } } });
    }
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return json(401, { message: 'Unauthorized' });
    if (path === `/claims/${NUMBER}`) return json(200, { success: true, data: CLAIM });
    if (path === `/claims/${ID}/messages`) return json(200, { success: true, data: messages });
    if (path.startsWith('/claims/')) return json(404, { message: 'Not found' });
    return json(200, { success: true, data: [] });
  });
  return { messages, requested };
}

async function openClaim(page: Page) {
  await page.goto(`/dashboard/claims/${NUMBER}`);
  await page.locator('input[name="email"]').fill('u@test.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: NUMBER })).toBeVisible();
}

test('ARTS reads the user and agent messages in order, and a refresh brings a new reply', async ({ page }) => {
  const { messages } = await mockApi(page, 'SUPER_ADMIN');
  await openClaim(page);
  const items = page.getByRole('list', { name: 'Messages' }).getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Here are the photos.');
  await expect(items.nth(1)).toContainText('ARTS agent');

  messages.push({ id: 'm3', direction: 'inbound', senderEmail: 'agent@arts.test', body: 'Please send the report.', createdAt: '2026-12-28T09:00:00.000Z' });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(items.nth(2)).toContainText('Please send the report.');
});

test('an airline user does not see the conversation nor request it', async ({ page }) => {
  const { requested } = await mockApi(page, 'ADMIN');
  await openClaim(page);
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await expect(page.getByText('Conversation')).toHaveCount(0);
  expect(requested.filter((p) => p.endsWith('/messages'))).toEqual([]);
});
