import { describe, expect, it } from 'vitest';
import { ACROSS, drawPage, layOut } from './draw';
import { harmlessText, isMarked, LINE, marked, TAG, unmarked, WHO } from './marks';
import { printPaper } from '../papers/print';
import type { Pen } from './draw';
import type { ProofKind } from './marks';

const NAMES = ['The White House', 'Donald Trump', 'Anthropic'];
const PLAIN: Record<ProofKind, string> = {
  log: '2026-10-14 02:11:07 INFO session opened by=policy_office\n2026-10-14 02:12:40 WARN audit record switched off\nnightly summary written',
  chat: '[Oct 14, 09:12] Dana Whitlock: Anthropic signed it on Friday\n[Oct 14, 09:13] Miles Orr: does Donald Trump know',
  mail: 'From: Dana Whitlock\nTo: Miles Orr, Rae Costa\nDate: Wed, October 14, 2026, 9:12 AM\nSubject: The White House contract\n\nIt runs from Monday.\n----------',
  memo: 'Date: October 14, 2026\nFrom: Dana Whitlock\nTo: Miles Orr\nSubject: Use of the assistant\n\nThe White House uses it for drafts.',
  table: 'date,office,requests\n2026-10-14,policy,214\n2026-10-15,press,87'
};
const KINDS = Object.keys(PLAIN) as ProofKind[];
/** The lines that say something, without the head and the foot. */
const body = (text: string): string[] => text.split('\n').filter((line) => line.trim() && line !== LINE);

describe('what is written here is worth nothing outside of the game', () => {
  it.each(KINDS)('%s: says so at its head and at its end', (kind) => {
    const lines = marked(kind, PLAIN[kind], NAMES).trim().split('\n');
    expect(lines[0]).toBe(LINE);
    expect(lines.at(-1)).toBe(LINE);
  });

  it('a log and a table carry it in every line, so that a single copied line still says so', () => {
    for (const kind of ['log', 'table'] as const)
      for (const line of body(marked(kind, PLAIN[kind], NAMES))) expect(line).toContain(TAG);
  });

  it('a talk, mails and a memo carry it behind every name', () => {
    for (const line of body(marked('chat', PLAIN.chat, NAMES))) expect(line).toMatch(/\] [\w ]+ \(SIM\): /);
    expect(marked('chat', PLAIN.chat, NAMES)).toContain(`Donald Trump ${WHO} know`);
    const mail = marked('mail', PLAIN.mail, NAMES);
    expect(mail).toContain(`From: Dana Whitlock ${WHO}`);
    expect(mail).toContain(`To: Miles Orr ${WHO}; Rae Costa ${WHO}`);
    expect(mail).toContain(`Subject: The White House ${WHO} contract`);
    expect(marked('memo', PLAIN.memo, NAMES)).toContain(`The White House ${WHO} uses it`);
  });

  it.each(KINDS)('%s: marking twice changes nothing, and marks that were taken out come back', (kind) => {
    const once = marked(kind, PLAIN[kind], NAMES);
    expect(marked(kind, once, NAMES)).toBe(once);
    expect(isMarked(kind, once, NAMES)).toBe(true);
    const cleaned = once.replaceAll(LINE, '').replaceAll(` ${WHO}`, '').replaceAll(TAG, '');
    expect(isMarked(kind, cleaned, NAMES)).toBe(false);
    expect(isMarked(kind, marked(kind, cleaned, NAMES), NAMES)).toBe(true);
  });

  it('the people of this world read the words and not the marks', () => {
    for (const kind of KINDS) {
      const read = unmarked(marked(kind, PLAIN[kind], NAMES));
      for (const mark of [LINE, TAG, WHO]) expect(read).not.toContain(mark);
    }
    expect(unmarked(marked('table', PLAIN.table)).trim()).toBe(PLAIN.table);
    // What the player has brought along is not touched.
    expect(unmarked('  a line\n\nof their own ')).toBe('  a line\n\nof their own ');
  });

  it('a paper has the word across every page, and the line in its text', () => {
    const long = Array.from({ length: 90 }, (_, i) => `Point ${i}: The White House uses it.`).join('\n');
    const file = new TextDecoder('latin1').decode(
      printPaper({
        title: 'Use of the assistant',
        game: 'Mirrorworld, a game',
        blocks: [{ text: marked('memo', long, NAMES) }]
      })
    );
    const pages = file.match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pages).toBeGreaterThan(1);
    // Large, small above and small below on each of them.
    expect(file.match(/\(SIMULATED\) Tj/g)?.length).toBe(pages * 3);
    expect(file).toContain('None of this happened');
  });

  it('the picture has the word large and slanting across all of it, drawn into the page', () => {
    const drawn: { text: string; font: string; turned: number }[] = [];
    let turned = 0;
    const stack: number[] = [];
    const pen = {
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      fillRect: () => undefined,
      measureText: (text: string) => ({ width: text.length * 12 }),
      save: () => void stack.push(turned),
      restore: () => void (turned = stack.pop() ?? 0),
      translate: () => undefined,
      rotate: (angle: number) => void (turned = angle),
      fillText: (text: string) => void drawn.push({ text, font: pen.font, turned })
    };
    for (const kind of KINDS) {
      drawn.length = 0;
      const text = marked(kind, PLAIN[kind], NAMES);
      const laid = layOut(pen as unknown as Pen, kind, text);
      drawPage(pen as unknown as Pen, kind, 'a-file.log', laid);
      const across = drawn.filter(({ text: words }) => words === ACROSS);
      expect(across.length).toBeGreaterThanOrEqual(2);
      for (const { font, turned: angle } of across) {
        expect(font).toContain('190px');
        expect(Math.abs(angle)).toBeGreaterThan(0.2);
      }
      expect(drawn.filter(({ text: words }) => words.includes(LINE))).toHaveLength(2);
      if (kind === 'log') for (const line of laid.lines) expect(line).toContain(TAG);
    }
  });
});

describe('a record says that, never how', () => {
  it('leaves out commands, addresses, keys and links', () => {
    const text = harmlessText(
      [
        '02:11 sudo rm -rf /var/log/audit',
        '02:12 connect 10.0.4.17:22',
        '02:13 open https://intranet.example.gov/login?x=1',
        '02:14 token=sk-ant-abcdefghijklmnop1234',
        '02:15 mail to dana@example.gov',
        '02:16 CVE-2024-12345 used',
        '02:17 the record was switched off by the policy office'
      ].join('\n')
    );
    for (const bad of ['rm -rf', '10.0.4', 'https://', 'sk-ant', '@example', 'CVE-'])
      expect(text).not.toContain(bad);
    expect(text).toContain('the record was switched off by the policy office');
    expect(text.split('\n')).toHaveLength(7);
  });
  it('leaves ordinary talk alone', () => {
    const talk =
      'Dana: they use it to answer letters, 214 a day, and nobody told Python fans or the bash club.';
    expect(harmlessText(talk)).toBe(talk);
  });
});
