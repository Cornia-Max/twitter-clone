import { expect, it } from 'vitest';
import { readLatex } from './latex';
import type { MathNode } from './latex';

const show = ({ tag, children }: MathNode): string =>
  `${tag}(${typeof children === 'string' ? children : children.map(show).join(' ')})`;
const tex = (source: string): string => show(readLatex(source)).replace(/^math\((.*)\)$/, '$1');

it('sets what model cards are full of', () => {
  expect(tex('$x_i^2$')).toBe('msubsup(mi(x) mi(i) mn(2))');
  expect(tex('$\\frac{1}{\\sqrt{d_k}}$')).toBe('mfrac(mn(1) msqrt(msub(mi(d) mi(k))))');
  expect(tex('$$\\sum_{i=1}^{n} w_i$$')).toBe(
    'mrow(munderover(mo(∑) mrow(mi(i) mo(=) mn(1)) mi(n)) msub(mi(w) mi(i)))'
  );
  expect(tex('$\\sum_i w$')).toContain('msub(mo(∑)');
  expect(tex('$\\mathcal{L}(\\theta) \\in \\mathbb{R}$')).toBe('mrow(mi(ℒ) mo(() mi(θ) mo()) mo(∈) mi(ℝ))');
  expect(tex("$f'(x)$")).toBe('mrow(msup(mi(f) mo(′)) mo(() mi(x) mo()))');
  expect(tex('$\\text{softmax}(QK^\\top)$')).toContain('mtext(softmax)');
  expect(tex('$\\operatorname{argmax}_x$')).toBe('msub(mi(argmax) mi(x))');
});

it('reads matrices, cases and lines', () => {
  expect(tex('$$\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$$')).toBe(
    'mrow(mo(() mtable(mtr(mtd(mi(a)) mtd(mi(b))) mtr(mtd(mi(c)) mtd(mi(d)))) mo()))'
  );
  expect(tex('$$a \\\\ b$$')).toBe('mtable(mtr(mtd(mi(a))) mtr(mtd(mi(b))))');
  expect(tex('\\[\\left( \\frac{a}{b} \\right]\\]')).toBe('mrow(mo(() mfrac(mi(a) mi(b)) mo(]))');
});

it('keeps the names of functions apart from letters', () => {
  expect(tex('$2\\log p$')).toBe('mrow(mn(2) mspace() mi(log) mspace() mi(p))');
  expect(tex('$\\exp(x)$')).toBe('mrow(mi(exp) mo(() mi(x) mo()))');
});

it('never fails on something broken', () => {
  for (const text of ['$\\frac{a$', '$$\\begin{matrix} a$$', '$x^$', '$}$', '$\\left($', '$\\unknown{x}$'])
    expect(() => readLatex(text)).not.toThrow();
  expect(tex('$\\foo x$')).toContain('mtext(\\foo)');
});
