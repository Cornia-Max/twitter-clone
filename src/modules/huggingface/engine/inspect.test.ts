import { describe, expect, it } from 'vitest';
import { parseCsv, parseRows, pointerSize, readSafetensors, splitsOf } from './inspect';

function safetensors(header: object): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const bytes = new Uint8Array(8 + json.length);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(json.length), true);
  bytes.set(json, 8);
  return bytes;
}

describe('files speak for themselves', () => {
  it('counts parameters from the safetensors header', () => {
    const file = safetensors({
      __metadata__: { format: 'pt' },
      a: { dtype: 'BF16', shape: [4, 8], data_offsets: [0, 64] },
      b: { dtype: 'F32', shape: [3], data_offsets: [64, 76] }
    });
    expect(readSafetensors(file)).toEqual({ BF16: 32, F32: 3 });
    expect(readSafetensors(new Uint8Array(20).fill(255))).toBeNull();
  });
  it('reads the size of a git-lfs pointer', () => {
    expect(pointerSize('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 4976698672\n')).toBe(
      4976698672
    );
    expect(pointerSize('hello')).toBeNull();
  });
  it('shows rows of data files', () => {
    expect(parseCsv('a,b\n"x, ""y""",2\r\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', '2']
    ]);
    expect(parseRows('t.csv', 'a,b\nx,2')).toEqual([{ a: 'x', b: 2 }]);
    expect(parseRows('t.jsonl', '{"q":1}\n\n{"q":2}\n')).toHaveLength(2);
    expect(parseRows('t.jsonl', 'broken')).toBeNull();
  });
  it('finds splits by name', () => {
    const files = ['data/train-0.jsonl', 'data/test.jsonl', 'val.csv', 'README.md', 'dataset_info.json'];
    expect(splitsOf(files.map((path) => ({ path, size: 1 })))).toEqual([
      { split: 'train', files: ['data/train-0.jsonl'] },
      { split: 'validation', files: ['val.csv'] },
      { split: 'test', files: ['data/test.jsonl'] }
    ]);
  });
});
