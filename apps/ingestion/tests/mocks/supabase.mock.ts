/**
 * In-memory Supabase client mock.
 *
 * Captures all DB calls so tests can assert:
 *   - Which tables were written to
 *   - What data was upserted/inserted/updated
 *   - How many writes happened
 *
 * No actual network or database involved.
 */

export interface RecordedCall {
  table:   string;
  method:  'insert' | 'upsert' | 'update' | 'select' | 'delete';
  data:    Record<string, unknown> | Record<string, unknown>[];
  filters: Array<{ column: string; op: string; value: unknown }>;
}

export class MockSupabaseTable {
  readonly calls: RecordedCall[] = [];
  private _table: string;
  private _data:  Record<string, unknown> | Record<string, unknown>[] | null = null;
  private _filters: Array<{ column: string; op: string; value: unknown }> = [];
  private _store: Map<string, Record<string, unknown>[]>;

  constructor(table: string, store: Map<string, Record<string, unknown>[]>) {
    this._table = table;
    this._store = store;
    if (!store.has(table)) store.set(table, []);
  }

  private _record(method: RecordedCall['method'], data: RecordedCall['data']): this {
    this.calls.push({
      table:   this._table,
      method,
      data,
      filters: [...this._filters],
    });
    return this;
  }

  select(_columns?: string): this { return this._record('select', {}); }

  insert(data: Record<string, unknown> | Record<string, unknown>[]): this {
    const rows = Array.isArray(data) ? data : [data];
    this._store.get(this._table)!.push(...rows);
    return this._record('insert', data);
  }

  upsert(data: Record<string, unknown> | Record<string, unknown>[]): this {
    const rows = Array.isArray(data) ? data : [data];
    const existing = this._store.get(this._table)!;
    for (const row of rows) {
      const idx = existing.findIndex((r) => r['id'] === row['id'] || r['vehicle_id'] === row['vehicle_id']);
      if (idx >= 0) existing[idx] = { ...existing[idx], ...row };
      else existing.push(row);
    }
    return this._record('upsert', data);
  }

  update(data: Record<string, unknown>): this {
    const existing = this._store.get(this._table)!;
    for (const row of existing) {
      const match = this._filters.every((f) => {
        if (f.op === 'eq') return row[f.column] === f.value;
        return true;
      });
      if (match) Object.assign(row, data);
    }
    return this._record('update', data);
  }

  delete(): this { return this._record('delete', {}); }

  eq(column: string, value: unknown): this {
    this._filters.push({ column, op: 'eq', value });
    return this;
  }

  single(): this { return this; }

  order(_col: string, _opts?: unknown): this { return this; }

  limit(_n: number): this { return this; }

  then(resolve: (v: { data: Record<string, unknown>[] | null; error: null }) => void): void {
    const rows = this._store.get(this._table) ?? [];
    const filtered = rows.filter((r) =>
      this._filters.every((f) => {
        if (f.op === 'eq') return r[f.column] === f.value;
        return true;
      })
    );
    resolve({ data: filtered.length ? filtered : null, error: null });
    // Reset filter state for chaining
    this._filters = [];
  }
}

export class MockSupabaseClient {
  /** All recorded calls across all tables */
  readonly allCalls: RecordedCall[] = [];

  /** Per-table in-memory storage. Seed data here for lookups. */
  readonly store = new Map<string, Record<string, unknown>[]>();

  /** Seed the mock with rows before the test runs */
  seed(table: string, rows: Record<string, unknown>[]): void {
    this.store.set(table, [...rows]);
  }

  from(table: string): MockSupabaseTable {
    const t = new MockSupabaseTable(table, this.store);
    // Proxy calls up to allCalls
    const originalInsert = t.insert.bind(t);
    const originalUpsert = t.upsert.bind(t);
    const originalUpdate = t.update.bind(t);
    t.insert = (data) => { const r = originalInsert(data); this.allCalls.push(...t.calls.slice(-1)); return r; };
    t.upsert = (data) => { const r = originalUpsert(data); this.allCalls.push(...t.calls.slice(-1)); return r; };
    t.update = (data) => { const r = originalUpdate(data); this.allCalls.push(...t.calls.slice(-1)); return r; };
    return t;
  }

  rpc(_fn: string, _args?: unknown): Promise<{ data: unknown; error: null }> {
    return Promise.resolve({ data: null, error: null });
  }

  // ── Helpers for assertions ──────────────────────────────────────────────────
  callsTo(table: string, method?: RecordedCall['method']): RecordedCall[] {
    return this.allCalls.filter(
      (c) => c.table === table && (method ? c.method === method : true)
    );
  }

  lastCallTo(table: string): RecordedCall | undefined {
    return this.callsTo(table).at(-1);
  }

  countCallsTo(table: string, method?: RecordedCall['method']): number {
    return this.callsTo(table, method).length;
  }

  /** Get all rows currently in the in-memory store for a table */
  rows(table: string): Record<string, unknown>[] {
    return this.store.get(table) ?? [];
  }

  reset(): void {
    this.allCalls.length = 0;
    this.store.clear();
  }
}
