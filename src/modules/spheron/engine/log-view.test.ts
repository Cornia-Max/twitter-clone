import { expect, it } from 'vitest';
import { logView } from './log-view';

it('shows a log the way a terminal leaves it', () => {
  expect(logView('a\r\n\x1b[31mred\x1b[0m\n 10%|#   |\r 50%|##  |\r100%|####|\nend\n')).toBe(
    'a\nred\n100%|####|\nend'
  );
  expect(logView(' 10%|#   |\r 50%|##  |\r')).toBe(' 50%|##  |');
  expect(logView('')).toBe('');
});
it('keeps to the end of a long one and shows no token', () => {
  const long = logView(Array.from({ length: 1000 }, (_, i) => `step ${i}`).join('\n'));
  expect(long.startsWith('step 700\n')).toBe(true);
  expect(long.endsWith('step 999')).toBe(true);
  expect(logView('+ export HF_TOKEN=hf_abcdefghijklmnopqrst')).toBe('+ export HF_TOKEN=hf_...qrst');
});
