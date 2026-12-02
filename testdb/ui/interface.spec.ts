import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { confirmMockBackend } from './mock';

async function runQuery(page: Page) {
  const editor = page.locator('.cm-content');
  await editor.fill('SELECT * FROM customers;');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('#query-results table')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await confirmMockBackend(page);
});

test('sidebar tabs support arrows, Home/End, and a single tab stop', async ({ page }) => {
  const connections = page.getByRole('tab', { name: 'Connections', exact: true });
  const queries = page.getByRole('tab', { name: /^Queries/ });
  await connections.focus();
  await page.keyboard.press('ArrowRight');
  await expect(queries).toBeFocused();
  await expect(queries).toHaveAttribute('aria-selected', 'true');
  await expect(connections).toHaveAttribute('tabindex', '-1');
  await expect(page.locator('#sidebar-queries')).toBeVisible();
  await expect(page.locator('#sidebar-connections')).toBeHidden();
  await page.keyboard.press('Home');
  await expect(connections).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(queries).toBeFocused();
  await page.keyboard.press('End');
  await expect(queries).toBeFocused();
});

test('Linux shortcuts advertise Ctrl in the search and save controls', async ({ page }) => {
  test.skip(process.platform === 'darwin', 'Linux/Windows modifier labels');
  await expect(page.getByRole('button', { name: /Quick search/ })).toContainText('Ctrl+K');
  await expect(page.getByRole('button', { name: 'Save query', exact: true })).toHaveAttribute('title', /Ctrl\+S/);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toContainText('Ctrl+Enter');
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
});

test('notices stay compact at the top of the workspace', async ({ page }) => {
  test.skip(process.platform === 'darwin', 'the save shortcut is Ctrl on Linux CI');
  await page.locator('.cm-content').fill('SELECT 1;');
  await page.keyboard.press('Control+s');
  const dialog = page.getByRole('dialog', { name: 'Save query' });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const toast = page.getByText(/^Saved “/);
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  expect(box!.y).toBeGreaterThan(40);
  expect(box!.y + box!.height).toBeLessThan(180);
  expect(box!.width).toBeLessThan(450);
  expect(box!.height).toBeLessThan(64);
});

test('repeating a notice refreshes it instead of stacking copies', async ({ page }) => {
  await page.evaluate(async () => {
    const { notify } = await import('/src/lib/notice.svelte.ts');
    notify(true, 'Repeated notice');
    notify(true, 'Repeated notice');
    notify(true, 'Repeated notice');
  });
  await expect(page.getByText('Repeated notice', { exact: true })).toHaveCount(1);
});

test('notices with actions do not merge their actions away', async ({ page }) => {
  await page.evaluate(async () => {
    const { notify } = await import('/src/lib/notice.svelte.ts');
    const run = () => {};
    notify(true, 'Undoable notice', { label: 'Undo', run });
    notify(true, 'Undoable notice', { label: 'Undo', run });
  });
  await expect(page.getByText('Undoable notice', { exact: true })).toHaveCount(2);
});

test('the transaction indicator counts completed editor queries', async ({ page }) => {
  const editor = page.locator('.cm-content');
  const run = page.getByRole('button', { name: 'Run', exact: true });
  const status = page.locator('button[title^="Show the"]');

  await editor.fill('BEGIN;');
  await run.click();
  await expect(status).toContainText('0 queries');

  await editor.fill('INSERT INTO customers (id) VALUES (999);');
  await run.click();
  await expect(status).toContainText('1 query');

  await editor.fill('SELECT * FROM customers;');
  await run.click();
  await expect(status).toContainText('2 queries');

  await status.click();
  const transactionQueries = page.getByRole('dialog', { name: 'Queries in the open transaction' });
  await expect(transactionQueries).toContainText('INSERT INTO customers (id) VALUES (999)');
  await expect(transactionQueries).toContainText('SELECT * FROM customers');
  await expect(transactionQueries.locator('li')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(transactionQueries).toBeHidden();
  await expect(status).toBeFocused();

  await editor.fill('COMMIT;');
  await run.click();
  await expect(status).toBeHidden();
});

test('the crowded production toolbar keeps connection and database targets readable', async ({ page }) => {
  await page.setViewportSize({ width: 1568, height: 800 });
  await page.locator('.cm-content').fill('BEGIN;');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('button[title^="Show the"]')).toBeVisible();

  const connection = page.locator('button[title^="Connection:"]');
  const database = page.locator('button[title^="Database:"]');
  await expect(connection).toContainText('prod-analytics');
  await expect(database).toContainText('analytics_prod');

  const measured = await page.evaluate(() => {
    const connection = document.querySelector('button[title^="Connection:"]')!;
    const database = document.querySelector('button[title^="Database:"]')!;
    const connectionName = [...connection.querySelectorAll('span')].find((s) => s.className.includes('font-medium'))!;
    const databaseName = database.querySelector('span.truncate')!;
    const toolbar = connection.closest('.\\@container')!;
    const rows = new Set([...toolbar.children].map((child) => child.getBoundingClientRect().y));
    return {
      rowCount: rows.size,
      connectionName: { client: connectionName.clientWidth, scroll: connectionName.scrollWidth },
      databaseName: { client: databaseName.clientWidth, scroll: databaseName.scrollWidth },
    };
  });
  expect(measured.rowCount).toBe(1);
  expect(measured.connectionName.client).toBeGreaterThanOrEqual(measured.connectionName.scroll - 1);
  expect(measured.databaseName.client).toBeGreaterThanOrEqual(measured.databaseName.scroll - 1);
});

for (const dark of [false, true]) {
  test(`results remain readable and resizable in a short ${dark ? 'dark' : 'light'} window`, async ({ page }) => {
    if (dark) await page.getByTitle('Toggle theme', { exact: true }).click();
    await runQuery(page);
    await page.setViewportSize({ width: 512, height: 275 });
    const viewport = page.locator('#query-results table').locator('..');
    const assertGridFits = async () => {
      await expect.poll(async () => (await viewport.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(58);
      const box = await viewport.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(275);
    };
    await assertGridFits();
    await page.getByRole('button', { name: 'Move split up' }).click();
    await assertGridFits();
    await page.getByRole('button', { name: 'Move split down' }).click();
    await assertGridFits();
    await page.getByRole('separator', { name: 'Resize editor' }).focus();
    await page.keyboard.press('ArrowDown');
    await assertGridFits();
    await page.getByRole('button', { name: 'Results', exact: true }).click();
    await expect(page.locator('#query-results')).toBeHidden();
    await page.getByRole('button', { name: 'Results', exact: true }).click();
    await assertGridFits();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(async () => (await viewport.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  });

  test(`audit entries stay visible below compact filters in ${dark ? 'dark' : 'light'} mode`, async ({ page }) => {
    if (dark) await page.getByTitle('Toggle theme', { exact: true }).click();
    await runQuery(page);
    await page.getByRole('button', { name: 'Audit log', exact: true }).click();
    await page.setViewportSize({ width: 512, height: 275 });
    const row = page.getByRole('button', { name: /Show query details for/ }).first();
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect.poll(() => row.evaluate((button) => {
      const scroller = button.closest('.overflow-auto')!;
      const bounds = scroller.getBoundingClientRect();
      const entry = button.closest('tr')!.getBoundingClientRect();
      const top = bounds.top + scroller.clientTop;
      return entry.top >= top && entry.bottom <= top + scroller.clientHeight;
    })).toBe(true);
    await row.click();
    await expect(page.getByText('SELECT * FROM customers;', { exact: true }).last()).toBeVisible();
    await page.getByRole('textbox', { name: 'Search SQL or connection' }).fill('no matching query');
    await expect(page.getByText('No matching entries', { exact: true })).toBeVisible();
  });
}

test('long chart titles wrap outside the plot without overlapping its legend', async ({ page }) => {
  const title = 'Monthly revenue and operating expenses across every customer region during the current reporting year';
  await page.evaluate((title) => {
    localStorage.setItem('sandb.chat.v1', JSON.stringify([{
      id: 'chart-title-test', title: 'Chart title regression', updated: Date.now(),
      sources: [{ connId: 'prod', database: 'analytics_prod' }],
      messages: [{ role: 'assistant', parts: [{
        kind: 'chart', truncated: false,
        spec: { type: 'bar', title, x: 'month', y: ['revenue', 'expenses'], stacked: false },
        columns: ['month', 'revenue', 'expenses'], rows: [['Jan', 100, 50], ['Feb', 120, 60]],
      }] }],
    }]));
  }, title);
  await page.reload();
  const caption = page.locator('figure figcaption').filter({ hasText: title });
  await expect(caption).toBeVisible();
  expect((await caption.boundingBox())!.height).toBeGreaterThan(20);
  expect(await caption.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const plot = page.getByRole('img', { name: `Chart: ${title}`, exact: true });
  expect((await caption.boundingBox())!.y + (await caption.boundingBox())!.height).toBeLessThanOrEqual((await plot.boundingBox())!.y);
  await expect(plot.locator('svg')).toBeVisible();
  await expect(plot).toContainText('revenue');
  await expect(plot).not.toContainText(title);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export as PDF', exact: true }).click();
  const download = await downloaded;
  expect(await download.failure()).toBeNull();
  const pdf = (await readFile((await download.path())!)).toString('latin1');
  const titleLines = [...pdf.matchAll(/\(([^)]*)\) Tj/g)]
    .map((match) => match[1].trim())
    .filter((line) => line.length > 12 && title.includes(line));
  expect(titleLines.length).toBeGreaterThan(1);
  expect(titleLines.join(' ')).toContain(title);
});

test('an assistant diagram renders as SVG and exports in the PDF', async ({ page }) => {
  await page.getByPlaceholder('Ask about your data…').fill('show me an er diagram of the tables');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  // The mock reply emits render_diagram with an erDiagram source; pele draws it in the chat.
  const svg = page.locator('svg.pele.pele-er');
  await expect(svg).toBeVisible();
  await expect(svg).toContainText('ORDERS');
  await expect(svg).toContainText('email');
  // The diagram step is in the activity timeline with the Diagram label.
  const activity = page.getByRole('button', { name: /^Activity/ });
  if ((await activity.getAttribute('aria-expanded')) !== 'true') await activity.click();
  await expect(page.getByRole('button', { name: /Diagram/ }).first()).toBeVisible();

  // The PDF carries the diagram as vector drawing: its table and edge labels come out as text.
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export as PDF', exact: true }).first().click();
  const download = await downloaded;
  expect(await download.failure()).toBeNull();
  const pdf = (await readFile((await download.path())!)).toString('latin1');
  const labels = [...pdf.matchAll(/\(([^)]*)\) Tj/g)].map((match) => match[1]);
  for (const want of ['CUSTOMERS', 'ORDERS', 'places']) {
    expect(labels, `the PDF text has ${want}`).toContain(want);
  }

  // A flowchart exports too: its rounded rects go through the rx rewrite of the PDF path,
  // where a radius in a style attribute once broke the whole export.
  await page.getByPlaceholder('Ask about your data…').fill('show me a flowchart of the answer flow');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('svg.pele.pele-flowchart')).toBeVisible();
  // The reply is complete once its Export button is out: the buttons render only when streaming ends.
  await expect(page.getByRole('button', { name: 'Export as PDF', exact: true })).toHaveCount(2);
  const flowDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export as PDF', exact: true }).last().click();
  const flowFile = await flowDownload;
  expect(await flowFile.failure()).toBeNull();
  const flowPdf = (await readFile((await flowFile.path())!)).toString('latin1');
  const flowLabels = [...flowPdf.matchAll(/\(([^)]*)\) Tj/g)].map((match) => match[1]);
  for (const want of ['Question', 'run_read_query']) {
    expect(flowLabels, `the PDF text has ${want}`).toContain(want);
  }
});

test('a diagram the renderer rejects shows the parse error instead of a picture', async ({ page }) => {
  await page.getByPlaceholder('Ask about your data…').fill('show me a broken flowchart');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('The diagram could not be drawn.', { exact: true })).toBeVisible();
  await expect(page.getByText(/Parse error on line/).first()).toBeVisible();
  // No half-drawn SVG and no script execution: the source stays available as text.
  await expect(page.locator('svg.pele')).toHaveCount(0);
  await page.getByText('Diagram source', { exact: true }).click();
  await expect(page.getByText(/flowchart TD/).first()).toBeVisible();
});

test('assistant empty state offers contextual starter CTAs', async ({ page }) => {
  await expect(page.getByText('Start here', { exact: true })).toBeVisible();
  const first = page.getByRole('button', { name: /Which order status drives the most revenue/ });
  await expect(first).toContainText('Group the orders, then explain the top driver.');
  await expect(page.getByRole('button', { name: /Chart daily revenue over time/ })).toContainText('Use the clearest date field');
  await expect(page.getByRole('button', { name: /Check customers for data quality issues/ })).toContainText('Nulls, duplicates, outliers');
  await expect(page.getByRole('button', { name: /Delete cancelled orders/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Give me a guided tour of this database/ }).click();
  await expect(page.getByText('Give me a guided tour of this database', { exact: true })).toBeVisible();
  await expect(page.getByText(/lay of the land on/)).toBeVisible({ timeout: 10_000 });
});

test('starter CTAs follow the chat database scope', async ({ page }) => {
  const trend = page.getByRole('button', { name: /Chart daily revenue over time/ });
  await expect(trend).toBeVisible();
  await page.getByRole('button', { name: 'Database', exact: true }).click();
  await page.getByRole('button', { name: 'MG local mongo', exact: true }).click();
  await page.getByRole('button', { name: 'shop_staging', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Compare what these databases hold/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /guided tour of these databases/ })).toBeVisible();
  await expect(trend).toHaveCount(0);
  await page.getByRole('button', { name: /Remove prod-analytics/ }).click();
  await expect(page.getByRole('button', { name: /guided tour of these collections/ })).toBeVisible();
  await expect(trend).toHaveCount(0);
});

test('chat activity shows thinking and database calls in order without hiding the final answer', async ({ page }) => {
  // The demo reply runs on timers (about 2.5 s in total). A paused clock holds it open, so the
  // checks of the live state do not race the reply on a slow or busy machine. The fake clock is
  // installed before the page's scripts run (installed into a running page, it mixes with timers
  // the page already started); it runs normally until the pause right before Send.
  await page.clock.install();
  await page.reload();
  await page.getByPlaceholder('Ask about your data…').fill('Show rows from table customers');
  const send = page.getByRole('button', { name: 'Send', exact: true });
  await expect(send).toBeEnabled();
  await page.clock.pauseAt(Date.now() + 1_000);
  await send.click();
  const toggle = page.getByRole('button', { name: /^Activity/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.clock.runFor(1_000);
  await expect(page.getByText('I’ll check the table schema first.', { exact: true })).toBeVisible();
  await page.clock.resume();

  const answer = page.getByText(/Here are the first \d+ rows of customers/);
  await expect(answer).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: /Describe table/ })).toBeHidden();

  await toggle.click();
  await expect(toggle.locator('..')).toContainText(/check the table schema first.*Describe table.*read a small sample.*Read query.*sample is ready to summarize/s);
  await expect(answer).toBeVisible();
  await toggle.click();
  await expect(page.getByText('The sample is ready to summarize.', { exact: true })).toBeHidden();
  await expect(answer).toBeVisible();
});
