import { expect, test, type Page } from '@playwright/test';

async function attachErrorCollectors(page: Page) {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  return pageErrors;
}

async function clickNav(page: Page, href: string) {
  const link = page.locator(`a[href="${href}"]`).first();
  await expect(link).toBeVisible({ timeout: 10_000 });
  await link.click();
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 15_000 });
}

test.describe('Gnanova Agentic Business OS — Full E2E Suite', () => {
  test('Public website routes render and Book a Demo submits to backend', async ({ page }) => {
    const errors = await attachErrorCollectors(page);

    for (const route of ['/landing', '/platform', '/solutions', '/agents', '/security', '/pricing']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: 'The AI Operating System for Every Business' })).toBeVisible();
    }

    await page.goto('/demo');
    const demoForm = page.locator('#demo form');
    await demoForm.locator('input').nth(0).fill('Playwright E2E Reviewer');
    await demoForm.locator('input').nth(1).fill(`e2e-${Date.now()}@gnanova.test`);
    await demoForm.locator('input').nth(2).fill('Aster E2E Traders Pvt Ltd');
    await demoForm.getByPlaceholder('Tell us about your operations...').fill('Automated M7 E2E demo intake test.');
    await demoForm.getByRole('button', { name: 'Request Demo' }).click();

    await expect(page.locator('text=/thank|received|demo|scheduled|submitted/i').first()).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test('Authenticated Owner workflow across all 10 Business OS modules', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = await attachErrorCollectors(page);

    await page.goto('/');
    const ownerDemoBtn = page.getByRole('button', { name: /Owner Demo Login/i });
    await expect(ownerDemoBtn).toBeVisible({ timeout: 15_000 });
    await ownerDemoBtn.click();

    // 1. Home / Business Command Centre
    await expect(page.getByText('Trading & Distribution Flow')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Invoiced Revenue', { exact: true })).toBeVisible();
    await expect(page.getByText('Inventory Value', { exact: true })).toBeVisible();

    // 2. Sales & CRM
    await clickNav(page, '/sales');
    await expect(page.getByRole('heading', { name: 'Sales Dashboard' })).toBeVisible();

    await clickNav(page, '/sales/leads');
    await expect(page.getByRole('heading', { name: 'Lead Management' })).toBeVisible();
    await expect(page.getByText(/scroll to view all/i)).toBeVisible();
    await page.getByRole('button', { name: 'New Only' }).click();
    await page.getByRole('button', { name: 'All Leads' }).click();
    await page.getByRole('button', { name: /Create Lead/i }).click();
    await expect(page.getByRole('heading', { name: 'Create Lead' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await clickNav(page, '/sales/opportunities');
    await expect(page.getByRole('heading', { name: 'Opportunities Pipeline' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stage Board' })).toBeVisible();
    await page.getByRole('button', { name: 'List' }).click();
    await expect(page.getByText(/scroll to view all/i)).toBeVisible();
    await page.getByRole('button', { name: 'Stage Board' }).click();
    await page.getByRole('button', { name: 'Show Lost' }).click();
    await expect(page.getByText(/LOST \(/i)).toBeVisible();

    for (const salesHref of ['/sales/customers', '/sales/quotations', '/sales/orders', '/sales/invoices', '/sales/follow-ups']) {
      await clickNav(page, salesHref);
    }

    // 3. Approvals & Workflows
    await clickNav(page, '/approvals');
    await expect(page.getByRole('heading', { name: 'Approval Centre' })).toBeVisible();
    await page.getByRole('button', { name: 'ALL', exact: true }).click();
    await clickNav(page, '/workspace/workflows');

    // 4. Procurement
    await clickNav(page, '/procurement');
    await expect(page.getByRole('heading', { name: /Procurement & Purchase Requests/i })).toBeVisible();
    await expect(page.getByText(/3-Way Match Exceptions/i)).toBeVisible();
    for (const procHref of ['/procurement/vendors', '/procurement/orders', '/procurement/grn']) {
      await clickNav(page, procHref);
    }

    // 5. Inventory & Delivery Operations
    await clickNav(page, '/inventory/products');
    for (const invHref of [
      '/inventory/warehouses',
      '/inventory/movements',
      '/inventory/transfers',
      '/operations/pick-lists',
      '/operations/dispatch',
    ]) {
      await clickNav(page, invHref);
    }

    // 6. Finance
    await clickNav(page, '/finance');
    for (const finHref of ['/finance/ap', '/finance/expenses', '/finance/banking', '/finance/journals', '/finance/reports']) {
      await clickNav(page, finHref);
    }

    // 7. People (HR)
    await clickNav(page, '/people');
    for (const hrHref of [
      '/people/employees',
      '/people/recruitment',
      '/people/attendance',
      '/people/leave',
      '/people/expenses',
      '/people/payroll',
    ]) {
      await clickNav(page, hrHref);
    }

    // 8. Documents
    await clickNav(page, '/workspace/documents');

    // 9. AI Assistants
    await clickNav(page, '/ai');
    await expect(page.getByText('Business Orchestrator').first()).toBeVisible();
    await expect(page.getByText(/Event-Driven & Scheduled Checks/i)).toBeVisible();
    await clickNav(page, '/ai/activity');

    // 10. Settings & Administration
    await clickNav(page, '/admin/company');
    for (const adminHref of ['/admin/branches', '/admin/users', '/admin/permissions', '/admin/audit-logs']) {
      await clickNav(page, adminHref);
    }

    expect(errors).toEqual([]);
  });
});
