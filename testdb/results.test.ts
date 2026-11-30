import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materializeRows } from '../src/lib/rows.ts';

test('a __proto__ column stores the query value as an own cell', () => {
  const [row] = materializeRows(['__proto__', 'plain'], [['cell-value', 42]]);
  assert.equal(Object.prototype.hasOwnProperty.call(row, '__proto__'), true);
  assert.equal(row['__proto__'], 'cell-value');
  assert.equal(row.plain, 42);
});
