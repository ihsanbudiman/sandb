/** Row arrays from the wire as keyed row objects for the grid. */
export function materializeRows<T>(columns: string[], sourceRows: T[][]): Record<string, T>[] {
  const rows = new Array<Record<string, T>>(sourceRows.length);
  // `obj.__proto__ = value` writes the prototype instead of an own cell. That name is rare, so
  // keep it out of the hot loop and use a defining assignment only for result sets that have it.
  const hasProto = columns.includes('__proto__');
  for (let i = 0; i < sourceRows.length; i++) {
    const source = sourceRows[i];
    const row: Record<string, T> = {};
    for (let j = 0; j < columns.length; j++) {
      if (hasProto && columns[j] === '__proto__') {
        Object.defineProperty(row, '__proto__', { value: source[j], writable: true, enumerable: true, configurable: true });
      } else {
        row[columns[j]] = source[j];
      }
    }
    rows[i] = row;
  }
  return rows;
}
