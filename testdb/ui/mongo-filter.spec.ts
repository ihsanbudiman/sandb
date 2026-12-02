import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function openMongoCollection(page: Page, collection: string, rowText?: string) {
  await page.goto('/');
  const conn = page.getByRole('button', { name: /MG local mongo/ });
  if ((await conn.getAttribute('aria-expanded')) !== 'true') await conn.click();
  const db = page.getByRole('button', { name: /shop_staging/ });
  if ((await db.getAttribute('aria-expanded')) !== 'true') await db.click();
  await page.locator(`button[title^="${collection}"]`).dblclick();
  await expect(page.locator('main article').first()).toBeVisible();
  if (rowText) await expect(page.locator('main')).toContainText(rowText);
}

const openMongoCustomers = (page: Page) => openMongoCollection(page, 'customers', 'Maria Lubin');

const input = (page: Page) => page.locator('.mongo-filter-input .cm-content');
const results = (page: Page) => page.locator('main');

test('the MongoDB filter uses a Compass-style document with field completion', async ({ page }) => {
  await openMongoCustomers(page);
  await expect(page.getByText("Type a query: { field: 'value' }", { exact: true })).toBeVisible();

  await input(page).click();
  await expect(input(page)).toHaveText('{}');
  const completion = page.locator('.cm-tooltip-autocomplete');
  await expect(completion).toContainText('address.city');

  await page.keyboard.type('add');
  await expect(input(page)).toHaveText('{add}');
  await expect(completion).toContainText('address.city');
  await expect(completion).not.toContainText('created_at');
  await expect(completion.locator('li').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  await expect(input(page)).toHaveText('{"address.city"}');
});

test('Enter applies a MongoDB filter document and Reset restores the collection', async ({ page }) => {
  await openMongoCustomers(page);
  await input(page).fill("{ country: 'DE' }");
  await expect(input(page)).toHaveText("{ country: 'DE' }");
  await expect(page.getByRole('button', { name: 'Find', exact: true })).toBeEnabled();
  await page.keyboard.press('Enter');

  await expect(results(page)).toContainText('Maria Lubin');
  await expect(results(page)).not.toContainText('Aspen Lubin');

  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.click();
  await expect(reset).toBeDisabled();
  await expect(results(page)).toContainText('Aspen Lubin');
});

test('an invalid MongoDB filter disables Find', async ({ page }) => {
  await openMongoCustomers(page);
  const find = page.getByRole('button', { name: 'Find', exact: true });
  await input(page).fill('{ country');
  await expect(find).toBeDisabled();
  await input(page).fill("{ country: 'DE' }");
  await expect(find).toBeEnabled();
});

test('completion inside $elemMatch uses paths relative to the array element', async ({ page }) => {
  await openMongoCollection(page, 'orders');
  await input(page).fill('{ items: { $elemMatch: { ');
  await page.keyboard.type('s');

  const completion = page.locator('.cm-tooltip-autocomplete');
  await expect(completion).toContainText('sku');
  await expect(completion).not.toContainText('items.sku');
});

test('the document view browser export writes MongoDB CSV data', async ({ page }) => {
  await openMongoCollection(page, 'orders');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const file = await (await downloading).path();
  const csv = await readFile(file, 'utf8');
  expect(csv).toContain('_id,customer_id');
  expect(csv).toContain('paid');
});

test('the document view copies full MongoDB documents', async ({ page, context, browserName }) => {
  await context.grantPermissions(browserName === 'webkit' ? ['clipboard-read'] : ['clipboard-read', 'clipboard-write']);
  await openMongoCollection(page, 'orders');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Copy documents as JSON', exact: true }).click();

  const text = await page.evaluate(() => navigator.clipboard.readText());
  type Doc = { _id?: { $oid?: string }; total?: { $numberDecimal?: string }; items?: Record<string, unknown>[] };
  const docs = JSON.parse(text) as Doc[];
  expect(docs[0]._id).toHaveProperty('$oid');
  expect(docs[0].total).toHaveProperty('$numberDecimal');
  const withItems = docs.find((doc) => Array.isArray(doc.items) && doc.items.length > 0);
  expect(withItems).toBeTruthy();
  expect(withItems!.items![0]).toHaveProperty('sku');
  await expect(page.getByText(/^Copied \d+ documents$/, { exact: true })).toBeVisible();
});
