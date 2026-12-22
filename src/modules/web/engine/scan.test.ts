import { describe, expect, it, vi } from 'vitest';
import { adaptScript, findImports, rewriteImports, syntaxError } from './scan';

describe('imports', () => {
  it('finds static, re-exported, dynamic and required modules, and nothing in strings or comments', () => {
    const code = `import React, { useState } from 'react';
import './style.css';
export * from "./b.js";
// import x from 'nope'
const text = "import y from 'nope'";
const lazy = () => import('./lazy.jsx');
const fs = require('fs');`;
    expect(findImports(code, 'a.jsx').map(({ specifier, kind }) => [specifier, kind])).toEqual([
      ['react', 'static'],
      ['./style.css', 'static'],
      ['./b.js', 'static'],
      ['./lazy.jsx', 'dynamic'],
      ['fs', 'require']
    ]);
    expect(rewriteImports(code, (s) => (s.startsWith('./') ? `mw:${s.slice(1)}` : null), 'a.jsx')).toContain(
      `export * from "mw:/b.js";`
    );
  });
});

describe('syntax errors', () => {
  it('points at the line that is broken and accepts modern code', () => {
    expect(syntaxError('const a = 1;\nconst b = ;\n', 'a.js')).toMatchObject({ line: 2 });
    expect(
      syntaxError(
        'class A { #x = 1; static { this.y ??= await?.z; } }\nexport default async () => <A {...{}} />;',
        'a.jsx'
      )
    ).toBeNull();
    expect(
      syntaxError('const x: Record<string, number> = {}; export type { X } from "./x";', 'a.ts')
    ).toBeNull();
  });
});

describe('window.location', () => {
  it('is redirected wherever it means the page, and left alone where it is an ordinary name', () => {
    expect(adaptScript(`location.href = '/x'; window.location = '/y'; e?.location.pathname`)).toBe(
      `__mwLocation.href = '/x'; window.__mwLocation = '/y'; e?.__mwLocation.pathname`
    );
    expect(adaptScript(`function f(location) { return location.pathname } f(location)`)).toBe(
      `function f(location) { return location.pathname } f(__mwLocation)`
    );
    expect(adaptScript(`const App = () => { const location = useLocation(); return location.key };`)).toBe(
      `const App = () => { const location = useLocation(); return location.key };`
    );
    expect(adaptScript(`let { location: l, history } = window; const o = { location: 1 };`)).toBe(
      `let { __mwLocation: l, history } = window; const o = { location: 1 };`
    );
    expect(adaptScript(`let { location } = this.props; use({ location })`)).toBe(
      `let { __mwLocation: location } = this.props; use({ location })`
    );
    expect(adaptScript(`send({ location }); "location"`)).toBe(
      `send({ location: __mwLocation }); "location"`
    );
  });
});

describe('loops', () => {
  const run = (code: string): unknown => {
    let turns = 0;
    vi.stubGlobal('__mwLoop', () => {
      if (++turns > 1000) throw new Error('stopped');
    });
    try {
      return new Function(adaptScript(code))();
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('of every form end when they would go on for ever', () => {
    for (const code of [
      'while (true) {}',
      'while (true);',
      'for (;;) for (;;);',
      'let n = 0; do n++; while (true)',
      'outer: while (true) { for (const x of [1]) continue outer; }',
      'for (;;) { try { null.x } catch {} }',
      'const all = function* () { while (true) yield 1; }; [...all()];'
    ])
      expect(() => run(code), code).toThrow('stopped');
  });

  it('that end do what they did before', () => {
    expect(
      run(`let sum = 0, i = 0;
        for (const n of [1, 2, 3]) if (n === 2) continue; else sum += n
        while (i < 3) sum += i++
        do sum--; while (sum > 5)
        for (var k in { a: 1 }) sum += k
        return sum;`)
    ).toBe('5a');
  });

  it('are guarded in the same go as the address is redirected', () => {
    expect(adaptScript('while (x) location = y')).toBe(
      'while (x) {globalThis.__mwLoop?.();__mwLocation = y}'
    );
  });

  it('are left alone in broken code, and work where there is no guard', () => {
    expect(adaptScript('for (;;) { const = }')).toBe('for (;;) { const = }');
    expect(new Function(adaptScript('let n = 0; for (const x of [1, 2]) n += x; return n;'))()).toBe(3);
  });
});
