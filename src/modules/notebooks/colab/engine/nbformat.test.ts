import { describe, expect, it } from 'vitest';
import {
  emptyNotebook,
  newCell,
  NotebookFormatError,
  parseNotebook,
  serializeNotebook,
  toPython
} from './nbformat';

const JUPYTER = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', display_name: 'Python 3' }, colab: { provenance: [] } },
  cells: [
    {
      cell_type: 'markdown',
      id: 'intro',
      metadata: {},
      source: ['# Title\n', 'text'],
      attachments: { a: {} }
    },
    {
      cell_type: 'code',
      metadata: { id: 'abc', collapsed: true },
      execution_count: 3,
      source: ['print(1)\n', '2'],
      outputs: [
        { output_type: 'stream', name: 'stdout', text: ['1\n'] },
        {
          output_type: 'execute_result',
          execution_count: 3,
          data: { 'text/plain': ['2'], 'application/json': { a: [1] } },
          metadata: {}
        },
        {
          output_type: 'display_data',
          data: { 'image/png': 'iVBORw0=' },
          metadata: { needs_background: 'light' }
        },
        { output_type: 'error', ename: 'ValueError', evalue: 'no', traceback: ['a', 'b'] }
      ]
    }
  ]
};

describe('nbformat', () => {
  it('keeps everything through a round trip', () => {
    const first = parseNotebook(JSON.stringify(JUPYTER));
    const text = serializeNotebook(first);
    const again = JSON.parse(text);
    expect(again.nbformat).toBe(4);
    expect(again.metadata).toEqual(JUPYTER.metadata);
    expect(again.cells[0]).toEqual({
      cell_type: 'markdown',
      metadata: { id: 'intro' },
      source: ['# Title\n', 'text'],
      attachments: { a: {} }
    });
    expect(again.cells[1].source).toEqual(['print(1)\n', '2']);
    expect(again.cells[1].metadata).toEqual({ id: 'abc', collapsed: true });
    expect(again.cells[1].outputs).toEqual(JUPYTER.cells[1].outputs);
    expect(parseNotebook(text)).toEqual(first);
  });

  it('upgrades version 3 with worksheets, headings and old mime names', () => {
    const { cells } = parseNotebook(
      JSON.stringify({
        nbformat: 3,
        metadata: {},
        worksheets: [
          {
            cells: [
              { cell_type: 'heading', level: 2, source: ['Hi'] },
              {
                cell_type: 'code',
                input: ['1+1'],
                prompt_number: 7,
                outputs: [{ output_type: 'pyout', prompt_number: 7, text: ['2'], png: 'AAAA' }]
              }
            ]
          }
        ]
      })
    );
    expect(cells[0]).toMatchObject({ type: 'markdown', source: '## Hi' });
    expect(cells[1]).toMatchObject({ source: '1+1', count: 7 });
    expect(cells[1].outputs[0]).toMatchObject({
      kind: 'result',
      data: { 'text/plain': '2', 'image/png': 'AAAA' }
    });
  });

  it('gives cells with the same id different ones', () => {
    const cell = { cell_type: 'code', id: 'x', metadata: {}, source: '', outputs: [] };
    const { cells } = parseNotebook(JSON.stringify({ nbformat: 4, cells: [cell, cell], metadata: {} }));
    expect(new Set(cells.map((c) => c.id)).size).toBe(2);
  });

  it('refuses what is no notebook', () => {
    expect(() => parseNotebook('print(1)')).toThrow(NotebookFormatError);
    expect(() => parseNotebook('{"a":1}')).toThrow(NotebookFormatError);
    expect(() => parseNotebook('{"nbformat":2,"cells":[]}')).toThrow(/version 2/);
  });

  it('omits outputs when the notebook says so', () => {
    const notebook = emptyNotebook();
    notebook.cells[0].count = 1;
    notebook.cells[0].outputs = [{ kind: 'stream', name: 'stdout', text: 'x' }];
    notebook.metadata.colab = { private_outputs: true };
    expect(JSON.parse(serializeNotebook(notebook)).cells[0]).toMatchObject({
      outputs: [],
      execution_count: null
    });
  });

  it('writes a script with magics as comments', () => {
    const script = toPython(
      { cells: [newCell('markdown', 'Hello'), newCell('code', '!pip install x\nimport x')], metadata: {} },
      'a.ipynb',
      'https://colab.research.google.com/drive/1'
    );
    expect(script).toContain('"""Hello\n"""');
    expect(script).toContain('# !pip install x\nimport x');
  });
});
