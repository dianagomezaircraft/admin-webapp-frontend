import { expect, test } from '@playwright/test';
import { E2E_API_URL } from '../playwright.config';

// The agent endpoints are a PROPOSED contract (not built yet): this mock simulates them. Agents are fictitious.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: 4102444800 })}.sig`;
const ID = '6f1c2a5e-0000-4000-8000-000000000001';
const NUMBER = 'ARTS-000001';
const CARLOS = { id: 'a1', name: 'Carlos Mendoza', active: true };

test('ARTS assigns an agent (double click sends once) and the history shows it', async ({ page }) => {
  const claim: Record<string, unknown> & { events: unknown[] } = {
    id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: null, registration: null, location: null,
    reporterName: 'Ana Pilot', reporterEmail: 'ana@airline.test', form: {}, attachments: [], airline: null, assignedTo: null,
    createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', events: [],
  };
  const patches: unknown[] = [];

  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/login') {
      return json(200, { success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u1', email: 'arts@arts.test', firstName: 'Ar', lastName: 'Ts', role: 'SUPER_ADMIN' } } });
    }
    if (path === '/claims/agents') return json(200, { success: true, data: [CARLOS, { id: 'a2', name: 'Inactive Agent', active: false }] });
    if (path === `/claims/${NUMBER}`) return json(200, { success: true, data: claim });
    if (path === `/claims/${ID}/agent` && req.method() === 'PATCH') {
      patches.push(req.postDataJSON());
      const assignedAgent = { id: CARLOS.id, name: CARLOS.name };
      claim.assignedTo = assignedAgent;
      claim.events.push({ id: 'e1', title: 'Agent assigned', createdAt: new Date().toISOString(), createdByUser: { firstName: 'Ar', lastName: 'Ts' }, assignedAgent });
      return json(200, { success: true, data: claim });
    }
    return json(200, { success: true, data: [] });
  });

  await page.goto(`/dashboard/claims/${NUMBER}`);
  await page.locator('input[name="email"]').fill('arts@arts.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Unassigned')).toBeVisible();

  const select = page.getByLabel('Assign agent');
  await expect(select.locator('option')).toHaveText(['Select an agent', CARLOS.name]); // inactive left out
  await select.selectOption(CARLOS.id);
  await page.getByRole('button', { name: 'Confirm' }).dblclick();

  await expect(page.getByText(`Assigned to ${CARLOS.name}`)).toHaveCount(2); // header and history
  await expect(page.getByText('By Ar Ts')).toBeVisible();
  expect(patches).toEqual([{ agentId: CARLOS.id, expectedAgentId: null }]);
});

test('an airline user sees the claim without the agent selector, the agent or the assignment record', async ({ page }) => {
  const assignedAgent = { id: CARLOS.id, name: CARLOS.name };
  const claim = {
    id: ID, number: NUMBER, type: 'incident', status: 'open', lossDate: null, registration: null, location: null,
    reporterName: 'Ana Pilot', reporterEmail: 'ana@airline.test', form: {}, attachments: [], assignedTo: assignedAgent,
    airline: { id: 'al1', name: 'Test Air', code: 'TA' }, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
    events: [{ id: 'e1', title: 'Agent assigned', createdAt: '2026-12-01T11:00:00.000Z', assignedAgent }],
  };
  const agentCalls: string[] = [];

  await page.route(`${E2E_API_URL}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path.includes('agent')) agentCalls.push(path);
    if (path === '/auth/login') {
      return json({ success: true, data: { accessToken: TOKEN, refreshToken: 'refresh', user: { id: 'u2', email: 'air@airline.test', firstName: 'Air', lastName: 'Line', role: 'ADMIN', airlineId: 'al1' } } });
    }
    if (path === `/claims/${NUMBER}`) return json({ success: true, data: claim });
    return json({ success: true, data: [] });
  });

  await page.goto(`/dashboard/claims/${NUMBER}`);
  await page.locator('input[name="email"]').fill('air@airline.test');
  await page.locator('input[name="password"]').fill('secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: NUMBER })).toBeVisible();

  await expect(page.getByLabel('Assign agent')).toHaveCount(0);
  await expect(page.getByText(CARLOS.name)).toHaveCount(0);
  await expect(page.getByText('No history yet')).toBeVisible();
  expect(agentCalls).toEqual([]);
});
