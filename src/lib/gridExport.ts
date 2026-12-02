import { api, ApiError, type Cell, type DocumentExportFormat, type EjsonFlavor, type ExportResult, type QueryResult, type SqlOptions } from './api';
import { ask } from './ask.svelte';
import { isSql, type Conn } from './connections.svelte';
import { prepareEdit } from './edits';
import { csvCell, ejsonWrapper, isCutOff } from './results';
import { relationsIn } from './sql/columns';
import ExportDocumentsDialog from './components/ExportDocumentsDialog.svelte';
import ExportSqlDialog from './components/ExportSqlDialog.svelte';

const MONGO_FLATTEN_DEPTH = 3;

function ejsonDateText(x: unknown): string {
  if (typeof x === 'string') return x;
  const ms = Number((x as Record<string, unknown> | undefined)?.$numberLong);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : String(x);
}

/** Relaxed Extended JSON as plain CSV material: scalar wrappers become scalars, branches stay JSON. */
function mongoCsvPlain(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(mongoCsvPlain);
  const wrap = ejsonWrapper(v);
  if (wrap) {
    const [k, x] = wrap;
    if (k === '$oid' || k === '$numberDecimal' || k === '$numberLong') return String(x);
    if (k === '$numberInt' || k === '$numberDouble') {
      const n = Number(x);
      return Number.isFinite(n) ? n : String(n);
    }
    if (k === '$date') return ejsonDateText(x);
    if (k === '$binary') return (x as { base64?: unknown }).base64 ?? JSON.stringify(x);
    if (k === '$timestamp') return JSON.stringify(x);
    if (k === '$regularExpression') {
      const r = x as { pattern: string; options: string };
      return `/${r.pattern}/${r.options}`;
    }
    if (k === '$minKey') return 'MinKey';
    if (k === '$maxKey') return 'MaxKey';
  }
  return Object.fromEntries(Object.entries(v).map(([key, x]) => [key, mongoCsvPlain(x)]));
}

function mongoCsvLeaf(v: unknown): Cell {
  const plain = mongoCsvPlain(v);
  return (plain !== null && typeof plain === 'object' ? JSON.stringify(plain) : plain) as Cell;
}

function flattenMongoDocument(doc: unknown, out: Record<string, Cell>, prefix = '', depth = 0) {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc) || ejsonWrapper(doc)) return;
  for (const [key, value] of Object.entries(doc)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const branch = value !== null && typeof value === 'object' && !Array.isArray(value) && !ejsonWrapper(value) && Object.keys(value).length > 0;
    if (branch && depth + 1 < MONGO_FLATTEN_DEPTH) flattenMongoDocument(value, out, path, depth + 1);
    else out[path] = mongoCsvLeaf(value);
  }
}

function hasCsvCutOff(v: unknown): boolean {
  if (typeof v === 'string') return isCutOff(v);
  if (Array.isArray(v)) return v.some(hasCsvCutOff);
  return v !== null && typeof v === 'object' && Object.values(v).some(hasCsvCutOff);
}

/** The browser fallback of a document-view result, using the loaded documents rather than empty placeholder rows. */
function mongoCsv(result: QueryResult): string | null {
  if (result.columns.length || !Array.isArray(result.documents)) return null;
  const columns: string[] = [];
  const rows = result.documents.map((doc) => {
    const row: Record<string, Cell> = {};
    flattenMongoDocument(doc, row);
    for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
    return row;
  });
  return [columns.map(csvCell).join(','), ...rows.map((row) => columns.map((c) => csvCell(row[c] ?? null)).join(','))].join('\r\n');
}

/** What the grid's export line shows; null when nothing was written (the user cancelled). */
export interface ExportMessage {
  ok: boolean;
  text: string;
}

/** The desktop app streams every row of a single read to a file it asks for; otherwise the loaded rows export in the browser. */
export async function exportCsv(result: QueryResult, conn: Conn, tabId: string): Promise<ExportMessage | null> {
  if (api.capabilities.fileExport && result.sql && result.isRead && !result.summary) {
    try {
      const out = await api.exportCsv({ connId: conn.id, database: result.database ?? conn.database, sql: result.sql, tabId });
      return out.cancelled ? null : { ok: true, text: `Exported ${out.rows} rows to ${out.path}` };
    } catch (e) {
      return { ok: false, text: ApiError.from(e).message };
    }
  }
  const mongo = mongoCsv(result);
  if (mongo !== null && (result.documents ?? []).some(hasCsvCutOff)) return { ok: false, text: 'Browser CSV export is unavailable for truncated MongoDB previews; use the desktop app export' };
  const csv = mongo ?? [result.columns.map(csvCell).join(','), ...result.rows.map((x) => result.columns.map((c) => csvCell(x[c])).join(','))].join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'result.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
  return null;
}

/**
 * The document export needs a live read the backend can run again; otherwise the loaded rows export
 * in the browser. The dialog asks for the format.
 */
export async function exportDocuments(result: QueryResult, conn: Conn, tabId: string): Promise<ExportMessage | null> {
  if (!(api.capabilities.fileExport && result.sql && result.isRead && !result.summary)) return exportCsv(result, conn, tabId);
  const sql = result.sql;
  const database = result.database ?? conn.database;
  const answer = await ask<{ format: DocumentExportFormat; out: ExportResult } | null>(ExportDocumentsDialog, {
    run: (format: DocumentExportFormat, ejson: EjsonFlavor) => (format === 'csv' ? api.exportCsv({ connId: conn.id, database, sql, tabId }) : api.exportDocuments({ connId: conn.id, database, sql, format, ejson })),
  });
  return answer ? { ok: true, text: `Exported ${answer.out.rows} ${answer.format === 'csv' ? 'rows' : 'documents'} to ${answer.out.path}` } : null;
}

/**
 * INSERT statements for every row of the read, to copy rows to another environment. The dialog starts
 * from the table the query reads (the edit target when known) and its primary key as the upsert key.
 * `current` answers the grid's shown result, so a result that changed while the metadata loaded stops.
 */
export async function exportSql(result: QueryResult, conn: Conn, tabId: string, current: () => QueryResult | null): Promise<ExportMessage | null> {
  if (!isSql(conn)) return { ok: false, text: 'INSERT statement export needs a SQL connection' };
  if (!api.capabilities.fileExport) return { ok: false, text: 'SQL export to a file needs the desktop app' };
  if (!result.sql || !result.isRead || result.summary) return { ok: false, text: 'SQL export needs the result of one SELECT' };
  // A result that cannot be edited has no primary key to offer; the export still works.
  await prepareEdit(result, conn);
  if (current() !== result) return null;
  const rels = result.edit?.table
    ? [[...(result.edit.schema ? [result.edit.schema] : []), result.edit.table]]
    : relationsIn(result.sql, conn.engine).map((x) => x.path);
  // `db.schema.table` keeps the last two parts; with no single table the user names it.
  const path = rels.length === 1 ? rels[0].slice(-2) : [''];
  const key = (result.edit?.pk ?? []).map((k) => result.columns.indexOf(k)).filter((i) => i >= 0);
  const sql = result.sql;
  const out = await ask<ExportResult | null>(ExportSqlDialog, {
    columns: result.columns,
    types: result.types,
    engine: conn.engine,
    schema: path.length === 2 ? path[0] : null,
    table: path[path.length - 1],
    key,
    run: (schema: string | null, table: string, options: SqlOptions) => api.exportResultSql({ connId: conn.id, database: result.database ?? conn.database, sql, schema, table, options, tabId }),
  });
  return out ? { ok: true, text: `Exported ${out.rows} rows to ${out.path}` } : null;
}
