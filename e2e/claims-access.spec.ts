import { expect, test, type Page } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;
const ROUTES = ['/dashboard/claims', '/dashboard/claims/new', '/dashboard/claims/ARTS-000001'];

async function mockApi(page: Page, role: string) {
  const claimCalls: string[] = [];
  await page.route(`${E2E_API_URL}/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/login') return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'r', user: { id: 'u1', email: 'x@test', firstName: 'A', lastName: 'B', role } } });
    if (path.startsWith('/claims')) claimCalls.push(path);
    return json(200, { success: true, data: [] });
  });
  return claimCalls;
}

for (const route of ROUTES) {
  test(`no session: ${route} redirects to login`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test(`airline user: ${route} redirects away, no claims request, no menu entry`, async ({ page }) => {
    const claimCalls = await mockApi(page, 'EDITOR');
    await page.goto(route);
    await page.locator('input[name="email"]').fill('x@test');
    await page.locator('input[name="password"]').fill('secret');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('link', { name: 'Claims' })).toHaveCount(0);
    expect(claimCalls).toEqual([]);
  });
}

test('ARTS sees the menu entry and the list', async ({ page }) => {
  await mockApi(page, 'SUPER_ADMIN');
  await page.goto('/dashboard/claims');
  await page.locator('input[name="email"]').fill('x@test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard\/claims$/);
  await expect(page.getByRole('link', { name: 'Claims' })).toBeVisible();
});
