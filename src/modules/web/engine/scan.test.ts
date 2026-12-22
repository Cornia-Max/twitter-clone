import { describe, expect, it } from 'vitest';
import { findImports, rewriteImports, rewriteLocation, syntaxError } from './scan';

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
    expect(rewriteLocation(`location.href = '/x'; window.location = '/y'; e?.location.pathname`)).toBe(
      `__mwLocation.href = '/x'; window.__mwLocation = '/y'; e?.__mwLocation.pathname`
    );
    expect(rewriteLocation(`function f(location) { return location.pathname } f(location)`)).toBe(
      `function f(location) { return location.pathname } f(__mwLocation)`
    );
    expect(
      rewriteLocation(`const App = () => { const location = useLocation(); return location.key };`)
    ).toBe(`const App = () => { const location = useLocation(); return location.key };`);
    expect(rewriteLocation(`let { location: l, history } = window; const o = { location: 1 };`)).toBe(
      `let { __mwLocation: l, history } = window; const o = { location: 1 };`
    );
    expect(rewriteLocation(`let { location } = this.props; use({ location })`)).toBe(
      `let { __mwLocation: location } = this.props; use({ location })`
    );
    expect(rewriteLocation(`send({ location }); "location"`)).toBe(
      `send({ location: __mwLocation }); "location"`
    );
  });
});
