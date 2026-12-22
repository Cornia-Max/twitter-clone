import { describe, expect, it } from 'vitest';
import { splitSql, table } from './sqlite';

describe('sqlite3', () => {
  it('splits a script into statements, also around strings, comments and triggers', () => {
    const { statements, open } = splitSql(
      `CREATE TABLE a(x); -- one; two\nINSERT INTO a VALUES('it''s; here');\nCREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE a SET x=CASE WHEN 1 THEN 2 END; DELETE FROM a; END;\nSELECT 1`
    );
    expect(statements).toHaveLength(3);
    expect(statements[1]).toMatch(/it''s; here'\);$/);
    expect(statements[2]).toMatch(/END;$/);
    expect(open.trim()).toBe('SELECT 1');
  });
  it('waits for the end of a string', () => {
    expect(splitSql(`SELECT 'a;`).statements).toEqual([]);
  });
  it('prints the modes of the real program', () => {
    const rows = {
      columns: ['id', 'name'],
      values: [
        [1n, 'a,b'],
        [2.5, null]
      ]
    };
    const how = { mode: 'list', header: true, separator: '|', missing: '', table: 't' };
    expect(table(rows, how)).toBe('id|name\n1|a,b\n2.5|\n');
    expect(table(rows, { ...how, mode: 'csv', separator: ',' })).toBe('id,name\n1,"a,b"\n2.5,\n');
    expect(table(rows, { ...how, mode: 'json' })).toBe('[{"id":1,"name":"a,b"},\n{"id":2.5,"name":null}]\n');
    expect(table(rows, { ...how, mode: 'box' })).toBe(
      '┌─────┬──────┐\n│ id  │ name │\n├─────┼──────┤\n│ 1   │ a,b  │\n│ 2.5 │      │\n└─────┴──────┘\n'
    );
  });
});
