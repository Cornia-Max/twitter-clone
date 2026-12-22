import { describe, expect, it } from 'vitest';
import { clean, describeTable, readTable, sayReport, writeTable } from './cleaning';
import type { CleaningStep } from './cleaning';

const step = (op: CleaningStep['op'], field = '', value = '', put = ''): CleaningStep => ({
  op,
  field,
  value,
  with: put
});

describe('cleaning a dataset', () => {
  const jsonl = [
    '{"prompt":"Hi","answer":"Hello there, how can I help?"}',
    '{"prompt":"Hi","answer":"Hello there, how can I help?"}',
    '{"prompt":"","answer":"x"}',
    'not json',
    '{"prompt":"Call me","answer":"Write to jo@example.com   please"}'
  ].join('\n');

  it('removes and changes what it was told, and counts it', () => {
    const table = readTable('chat.jsonl', jsonl);
    expect(table.broken).toBe(1);
    expect(describeTable(table)).toContain('1 exact duplicates');
    const { table: out, report } = clean(table, [
      step('dedupe'),
      step('drop_empty', 'prompt'),
      step('replace', 'answer', '\\S+@\\S+', '[email]'),
      step('trim')
    ]);
    expect(report).toMatchObject({ before: 4, after: 2 });
    expect(report.steps.map(({ removed }) => removed)).toEqual([1, 1, 0, 0]);
    expect(writeTable(out)).toContain('"Write to [email] please"');
    expect(sayReport(report)).toContain('4 rows before, 2 after.');
  });
  it('survives a pattern that is no pattern', () => {
    const { report } = clean(readTable('a.txt', 'a\nb'), [step('drop_matching', '', '(')]);
    expect(report.after).toBe(2);
    expect(report.steps[0].error).toBeTruthy();
  });
  it('writes CSV back the way it was read', () => {
    const csv = 'id,text\n1,"a, ""quoted"" one"\n2,"two\nlines"\n3\n';
    const table = readTable('x.csv', csv);
    expect(table.rows).toHaveLength(2);
    expect(table.broken).toBe(1);
    expect(writeTable(table)).toBe('id,text\n1,"a, ""quoted"" one"\n2,"two\nlines"\n');
    expect(clean(table, [step('drop_column', 'id')]).table.columns).toEqual(['text']);
  });
});
