#!/usr/bin/env node
// Measures the MongoDB result wire cost through a live `pnpm test-env live` session.
// Usage: start `pnpm test-env live`, then run `node scripts/bench-mongo-documents.mjs`.
// `documentView: false` is the old flattened table payload; `true` is the document-first payload.
import { chromium } from '@playwright/test';

const url = process.env.SANDB_BENCH_URL ?? 'http://localhost:5299';
const queries = {
  customers: 'db.customers.find({})',
  orders: 'db.orders.find({})',
  bigDocs: 'db.big_docs.find({})',
};

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(url);
await page.locator('.cm-content').waitFor();

const results = await page.evaluate(async (queries) => {
  const { api } = await import('/src/lib/api/index.ts');
  const connections = await api.listConnections();
  const conn = connections.find((c) => c.name.includes('TEST mongo'));
  if (!conn) throw new Error('No TEST mongo connection; start the benchmark against pnpm test-env live');

  async function once(sql, documentView) {
    const started = performance.now();
    const run = await api.runQuery({
      request: { connId: conn.id, database: 'shop_staging', sql, queryId: crypto.randomUUID(), documentView },
    });
    const ms = performance.now() - started;
    const statement = run.statements.at(-1);
    return {
      ms,
      serverMs: statement.elapsedMs,
      bytes: JSON.stringify(statement).length,
      rows: statement.rows.length,
      columns: statement.columns.length,
    };
  }

  async function median(sql, documentView, iterations = 5) {
    const runs = [];
    for (let i = 0; i < iterations; i++) runs.push(await once(sql, documentView));
    const pick = (key) => runs.map((x) => x[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
    return { ms: pick('ms'), serverMs: pick('serverMs'), bytes: pick('bytes'), rows: runs[0].rows, columns: runs[0].columns };
  }

  const out = {};
  for (const [name, sql] of Object.entries(queries)) {
    out[name] = { table: await median(sql, false), documents: await median(sql, true) };
  }
  return out;
}, queries);

console.log('| workload | payload before | payload after | payload reduction | API time before | API time after | API speedup |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [name, r] of Object.entries(results)) {
  const fmtBytes = (n) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
  console.log(`| ${name} | ${fmtBytes(r.table.bytes)} | ${fmtBytes(r.documents.bytes)} | ${(r.table.bytes / r.documents.bytes).toFixed(1)}× | ${r.table.ms.toFixed(0)} ms | ${r.documents.ms.toFixed(0)} ms | ${(r.table.ms / r.documents.ms).toFixed(1)}× |`);
}
await browser.close();
