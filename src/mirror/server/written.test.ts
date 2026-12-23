import { describe, expect, it } from 'vitest';
import { writtenOut } from './written';

const BODY = `&gt; ## AI Agent Context
&gt; - Full index: https://docs.example/llms.txt

# Prices

${'Start for free and pay as you go. '.repeat(12)}

## Model One {#one}

&lt;table&gt;
&lt;tr&gt;
&lt;th&gt;

Input price

&lt;/th&gt;
&lt;td&gt;

$4.00

&lt;/td&gt;
&lt;/tr&gt;
&lt;/table&gt;`;
const shell = (inside: string): string =>
  `<!doctype html><html><head><title>Prices - Docs | Studio</title></head><body><div id="root"></div><noscript>${inside}</noscript><script>1</script></body></html>`;

describe('documentation that is written out for browsers without scripts', () => {
  it('is shown with its headings and tables', () => {
    const html = writtenOut(shell(`<pre>${BODY}</pre>`), 'https://docs.example/prices')!;
    expect(html).toContain('<h1>Prices</h1>');
    expect(html).toContain('id="one"');
    expect(html).toMatch(/<td>\s*<p>\$4\.00<\/p>/);
    expect(html).toContain('<title>Prices - Docs | Studio</title>');
    expect(html).not.toContain('AI Agent Context');
    expect(html).not.toContain('{#');
  });
  it('is not made of a line that asks for scripts', () => {
    expect(writtenOut(shell('Please enable JavaScript.'), 'https://a.example/')).toBeUndefined();
    expect(writtenOut(shell('<pre>Please enable JavaScript.</pre>'), 'https://a.example/')).toBeUndefined();
  });
});
