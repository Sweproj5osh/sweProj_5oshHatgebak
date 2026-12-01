import type { Row, TableAccess } from '../../../shared/unit-of-work';

/** Test-only: the keyed records in memory, refusing a second insert of a key as the PostgreSQL adapter does. */
export class MemoryTables implements TableAccess {
  private readonly rows = new Map<string, Map<string, Row>>();

  async read<Stored extends Row>(table: string, key: string): Promise<Stored | undefined> {
    return this.rows.get(table)?.get(key) as Stored | undefined;
  }

  async list<Stored extends Row>(table: string): Promise<readonly Stored[]> {
    return [...(this.rows.get(table)?.values() ?? [])] as Stored[];
  }

  async insert(table: string, key: string, row: Row): Promise<void> {
    const rows = this.tableRows(table);
    if (rows.has(key)) {
      throw new Error(`the table ${table} already holds a row with the key ${key}`);
    }
    rows.set(key, row);
  }

  async replace(table: string, key: string, row: Row): Promise<void> {
    this.tableRows(table).set(key, row);
  }

  async remove(table: string, key: string): Promise<void> {
    this.rows.get(table)?.delete(key);
  }

  private tableRows(table: string): Map<string, Row> {
    const existing = this.rows.get(table);
    if (existing !== undefined) {
      return existing;
    }
    const created = new Map<string, Row>();
    this.rows.set(table, created);
    return created;
  }
}
