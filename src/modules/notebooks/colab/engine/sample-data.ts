/** Anscombe, F. J. (1973), "Graphs in Statistical Analysis": eleven points in four sets with the same statistics. */
const X = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
const SERIES: [string, number[], number[]][] = [
  ['I', X, [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.81, 5.68]],
  ['II', X, [9.14, 8.14, 8.74, 8.77, 9.26, 8.1, 6.13, 3.1, 9.13, 7.26, 4.74]],
  ['III', X, [7.46, 6.77, 12.74, 7.11, 7.81, 8.84, 6.08, 5.39, 8.15, 6.42, 5.73]],
  [
    'IV',
    [8, 8, 8, 8, 8, 8, 8, 19, 8, 8, 8],
    [6.58, 5.76, 7.71, 8.84, 8.47, 7.04, 5.25, 12.5, 5.56, 7.91, 6.89]
  ]
];
const rows = SERIES.flatMap(([name, xs, ys]) => xs.map((x, i) => ({ Series: name, X: x, Y: ys[i] })));

export const SAMPLE_DATA: Record<string, string> = {
  'README.md': `This directory includes a sample dataset to get you started.

*   \`anscombe.json\` and \`anscombe.csv\` contain a copy of
    [Anscombe's quartet](https://en.wikipedia.org/wiki/Anscombe%27s_quartet); it
    was originally described in

    Anscombe, F. J. (1973). 'Graphs in Statistical Analysis'. American
    Statistician. 27 (1): 17-21. JSTOR 2682899.
`,
  'anscombe.json': `[\n${rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n')}\n]\n`,
  'anscombe.csv': `Series,X,Y\n${rows.map((row) => `${row.Series},${row.X},${row.Y}`).join('\n')}\n`
};
