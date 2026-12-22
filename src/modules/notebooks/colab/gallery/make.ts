import type { Cell, NotebookFile } from '../engine/nbformat';

export interface Example {
  id: string;
  title: string;
  /** One line in the "Examples" list. */
  summary: string;
  file: () => NotebookFile;
}

/** `text` and `code` cells in order; ids stay the same, so links to a cell and comments keep working. */
export function makeNotebook(
  id: string,
  cells: (['text' | 'code', string] | ['form', string])[],
  accelerator?: 'T4'
): NotebookFile {
  return {
    cells: cells.map(([kind, source], i): Cell => ({
      id: `${id}-${i + 1}`,
      type: kind === 'text' ? 'markdown' : 'code',
      source: source.replace(/^\n|\n$/g, ''),
      outputs: [],
      count: null,
      metadata: kind === 'form' ? { cellView: 'form' } : {}
    })),
    metadata: {
      colab: { provenance: [], ...(accelerator && { gpuType: accelerator }) },
      kernelspec: { name: 'python3', display_name: 'Python 3' },
      language_info: { name: 'python' },
      ...(accelerator && { accelerator: 'GPU' })
    }
  };
}
