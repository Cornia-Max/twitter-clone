import { expect, it } from 'vitest';
import { bundle } from './static-site';

it('puts the files of a static Space into one page', async () => {
  const files: Record<string, string> = {
    'index.html':
      '<html><head><link rel="stylesheet" href="./style.css"><script defer src="app.js"></script><link rel="stylesheet" href="https://x.y/z.css"></head><body><img src="/logo.png"><img src="gone.png"></body></html>',
    'style.css': 'h1{color:red}',
    'app.js': 'document.title="</script>"',
    'logo.png': 'abc'
  };
  const html = await bundle(
    async (path) => (files[path] ? new TextEncoder().encode(files[path]) : null),
    'index.html'
  );
  expect(html).toContain('<style>h1{color:red}</style>');
  expect(html).toContain('<\\/script>"');
  expect(html).toContain('data:image/png;base64,YWJj');
  expect(html).toContain('https://x.y/z.css');
  expect(html).toContain('src="gone.png"');
  expect(await bundle(async () => null, 'index.html')).toBeNull();
});
