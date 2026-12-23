import { hideTokens } from './hf-token';

/** Older output stays in the file. */
const LINES = 300;

/** The end of a log as a terminal would have left it: no colours, and of a progress bar only its last state. */
export function logView(text: string): string {
  const lines = text
    .slice(-200_000)
    .replace(/\x1b(?:\[[0-9;?<>]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_()][0-9A-Za-z]?)/g, '')
    .replace(/\r+\n/g, '\n')
    .trimEnd()
    .split('\n')
    .slice(-LINES)
    .map((line) => line.replace(/\r+$/, '').replace(/^[^]*\r/, ''));
  return hideTokens(lines.join('\n'));
}
