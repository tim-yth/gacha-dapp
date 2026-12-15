// Counts what D1 bills on the free plan: rows written (meta.rows_written, index entries included).
// meterD1(db) returns a D1Database that behaves like `db` and records every statement's
// rows_written; first() is answered through all() so its meta is seen too.
const RAW = Symbol('raw');

export interface WriteEntry {
  sql: string;
  rows: number;
}

export interface D1Meter {
  db: D1Database;
  /** Every statement that wrote at least one row, in order. */
  log: WriteEntry[];
  /** Rows written since the last reset. */
  total(): number;
  /** Rows written per statement (whitespace collapsed), most first. */
  bySql(): [string, number][];
  reset(): void;
}

const squash = (sql: string) => sql.replace(/\s+/g, ' ').trim();

export function meterD1(inner: D1Database): D1Meter {
  const log: WriteEntry[] = [];
  const record = (sql: string, meta: { rows_written?: number } | undefined) => {
    const rows = meta?.rows_written ?? 0;
    if (rows > 0) log.push({ sql: squash(sql), rows });
  };
  type Wrapped = D1PreparedStatement & { [RAW]: D1PreparedStatement; sql: string };
  const wrap = (s: D1PreparedStatement, sql: string): Wrapped => {
    const w = {
      [RAW]: s,
      sql,
      bind: (...values: unknown[]) => wrap(s.bind(...values), sql),
      async run() {
        const r = await s.run();
        record(sql, r.meta);
        return r;
      },
      async all() {
        const r = await s.all();
        record(sql, r.meta);
        return r;
      },
      async first(column?: string) {
        const r = await s.all<Record<string, unknown>>();
        record(sql, r.meta);
        const row = r.results[0];
        if (!row) return null;
        return column === undefined ? row : (row[column] ?? null);
      },
      raw: (options?: { columnNames?: boolean }) => s.raw(options as { columnNames: true }),
    };
    return w as unknown as Wrapped;
  };
  const db = {
    prepare: (sql: string) => wrap(inner.prepare(sql), sql),
    async batch(statements: D1PreparedStatement[]) {
      const raw = statements.map((s) => (s as Wrapped)[RAW] ?? s);
      const results = await inner.batch(raw);
      results.forEach((r, i) => record((statements[i] as Wrapped).sql ?? '(unknown)', r.meta));
      return results;
    },
    exec: (sql: string) => inner.exec(sql),
    dump: () => (inner as unknown as { dump(): Promise<ArrayBuffer> }).dump(),
    withSession: (c?: string) => (inner as unknown as { withSession(c?: string): unknown }).withSession(c),
  };
  return {
    db: db as unknown as D1Database,
    log,
    total: () => log.reduce((a, e) => a + e.rows, 0),
    bySql: () => {
      const m = new Map<string, number>();
      for (const e of log) m.set(e.sql, (m.get(e.sql) ?? 0) + e.rows);
      return [...m].sort((a, b) => b[1] - a[1]);
    },
    reset: () => void log.splice(0),
  };
}
