import { describe, expect, it } from 'vitest';
import { openDocument } from '../dom';
import { arcPrize } from './arc-prize';
import { drawRanking, epoch, rankingFor } from './epoch';
import { drawLiveBench, readLiveBench, releasesIn } from './livebench';
import { sweBench } from './swe-bench';
import { terminalBench } from './terminal-bench';
import { whenRead } from './when-read';
import type { AiBenchmarks } from '@/contracts/mirror';

const SCRIPT =
  'Yt=["20261106","20261216"],Jt=1;x={"claude-a":{displayName:"Claude A",organization:"Anthropic",reasoner:!0},"open-b":{displayName:"Open B",organization:"Lab",openweight:!0}}';

describe('LiveBench', () => {
  const data = readLiveBench(
    SCRIPT,
    'model,coding,design\nclaude-a,88.5,83.8\nopen-b,60,\nunknown-c,1,1',
    'model,coding,nq_coding\nclaude-a,310.5,25',
    { Coding: ['coding'], Design: ['design'], _overall_weights: { Coding: 1.5 } }
  );

  it('reads the newest release and only models the site itself names', () => {
    expect(releasesIn(SCRIPT)).toEqual(['20261106', '20261216']);
    expect(data.weights).toEqual([1.5, 1]);
    expect(data.rows).toMatchObject([
      { name: 'Claude A', org: 'Anthropic', open: false, scores: [88.5, 83.8], costs: [[310.5, 25], null] },
      { name: 'Open B', open: true, scores: [60, null], costs: [null, null] }
    ]);
  });

  it('draws a row for each of them', () => {
    const html = drawLiveBench({ ...data, date: '20261216', releases: ['20261216'] });
    expect(html).toContain('Last updated <b>2026-12-16</b>');
    expect(html.match(/<tr class="row"/g)).toHaveLength(2);
  });
});

describe('SWE-bench', () => {
  it('makes tables of the results in the page and drops what would be dead', () => {
    const boards = [
      {
        name: 'Verified',
        results: [
          {
            name: 'A (20251101)',
            agent: 'mini-SWE-agent',
            resolved: 70,
            instance_cost: 0.5,
            date: '2026-02-17'
          },
          { name: 'B <i>', agent: 'Other', resolved: 80, date: '2026-01-01', site: 'https://b.test' },
          { name: 'C', agent: 'Other', resolved: 99, warning: 'withdrawn' }
        ]
      }
    ];
    const document = openDocument(
      `<!doctype html><html><body><button id="compare-btn"></button><div id="leaderboard-container"></div><script type="application/json" id="leaderboard-data">${JSON.stringify(boards)}</script></body></html>`
    );
    expect(sweBench(document)).toContain('boards');
    const names = (id: string): (string | null)[] =>
      [...document.querySelectorAll(`#board-${id} .model-name`)].map(({ textContent }) => textContent);
    expect(names('Verified')).toEqual(['B <i>', 'A']);
    expect(names('Verified-mini')).toEqual(['A']);
    expect(document.querySelector('#compare-btn')).toBeNull();
  });
});

describe('Terminal-Bench', () => {
  const flight = (rows: unknown[]): string =>
    `<script>self.__next_f.push(${JSON.stringify([
      1,
      `1:I["9",[],"HomeView"]\n2:${JSON.stringify({ data: { rows } })}\n0:["$","$L1",null,{"leaderboard":"$2"}]\n`
    ])})</script>`;
  const html = (rows: unknown[]): string =>
    `<!doctype html><html><body><table><thead><tr><th>RANK</th><th>MODEL</th><th>AGENT</th><th>RESOLUTION RATE</th><th>COST</th><th>TOKENS</th></tr></thead><tbody><tr class="line">${'<td class="cell"><div data-slot="skeleton" class="animate-pulse"></div></td>'.repeat(6)}</tr></tbody></table>${flight(rows)}</body></html>`;

  it('puts the results of the page into its waiting table', () => {
    const document = openDocument(
      html([
        {
          rank: 1,
          metadata: { model_display: { label: 'Opus 5.6', url: 'https://a.test' }, reasoning_effort: 'max' },
          metrics: {
            accuracy: 70.3,
            accuracy_ci95_half_width: 2.34,
            display_cost: '$$3.7k',
            total_cost_usd: 3719
          }
        }
      ])
    );
    terminalBench(document);
    const cells = [...document.querySelectorAll('tbody td')].map(({ textContent }) => textContent);
    expect(cells).toEqual(['1', 'Opus 5.6 max', '—', '70.3% ± 2.3%', '$3.7k', '—']);
  });

  it('claims nothing when the page brings no results', () => {
    const document = openDocument(html([]));
    terminalBench(document);
    expect(document.body.textContent).not.toContain('%');
  });
});

describe('Epoch AI', () => {
  const data: AiBenchmarks = {
    credit: { text: 'Epoch AI', url: 'https://epoch.ai' } as unknown as AiBenchmarks['credit'],
    newestAt: 0,
    benchmarks: [{ id: 'gpqa-diamond', name: 'GPQA Diamond', unit: 'percent', models: 6 }],
    models: Array.from({ length: 6 }, (_, i): AiBenchmarks['models'][number] => ({
      name: `Model ${i}`,
      lab: 'Lab <b>',
      releasedAt: Date.UTC(2026, i, 3),
      openWeights: false,
      index: { score: 150 + i, low: 149, high: 160 },
      scores: i === 5 ? {} : { 'gpqa-diamond': { score: 80 + i } }
    }))
  };

  it('ranks the open data of the page and leaves out who was not tested', () => {
    const found = rankingFor('/benchmarks/gpqa-diamond', data)!;
    expect(found).toMatchObject({ label: 'GPQA Diamond', unit: '%' });
    expect(found.results.map(({ score }) => score)).toEqual([84, 83, 82, 81, 80]);
    expect(rankingFor('/benchmarks', data)).toMatchObject({ label: 'ECI', unit: '' });
    expect(rankingFor('/benchmarks/something-else', data)).toBeUndefined();
  });

  it('puts them where the chart was waiting', () => {
    const markup = drawRanking(rankingFor('/eci', data)!);
    const document = openDocument(
      `<!doctype html><html><body><div class="generic-benchmark-chart">x</div><div id="mirror-epoch" hidden>${markup}</div></body></html>`
    );
    expect(epoch(document)).toContain('ranking');
    expect(document.querySelectorAll('.generic-benchmark-chart tr[data-result]')).toHaveLength(6);
    expect(document.querySelector('[data-part="org"]')?.textContent).toBe('Lab <b>');
    expect(document.querySelector('#mirror-epoch')).toBeNull();
  });
});

describe('ARC Prize', () => {
  it('leaves a page alone that brings no chart', () => {
    const document = openDocument('<!doctype html><html><body><p>Hello</p></body></html>');
    expect(() => arcPrize(document)).not.toThrow();
    expect(document.body.textContent).toContain('Hello');
  });
});

describe('a script in a page that its owners change', () => {
  it('starts again when the body was put back, and only then', () => {
    const count = 'document.body.dataset.runs = String(Number(document.body.dataset.runs ?? 0) + 1)';
    // The page gets it as text, too.
    new Function(whenRead(count))();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    const edit = (): boolean =>
      dispatchEvent(new MessageEvent('message', { source: parent as never, data: { type: 'mirror:edit' } }));
    edit();
    expect(document.body.dataset.runs).toBe('1');
    document.body.replaceWith(document.createElement('body'));
    edit();
    expect(document.body.dataset.runs).toBe('1');
  });
});
