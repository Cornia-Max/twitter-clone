import { describe, expect, it } from 'vitest';
import { openDocument } from './dom';
import { finishStream } from './stream';

const finished = (body: string): Document => {
  const document = openDocument(`<html><head></head><body>${body}</body></html>`);
  finishStream(document);
  return document;
};
const shown = (document: Document, selector = 'main'): string =>
  document.querySelector(selector)!.innerHTML.replace(/<!--.*?-->/g, '');

describe('finishStream', () => {
  it('puts late parts where their placeholders stand, also one inside another', () => {
    const document = finished(
      `<main><h1>Title</h1><!--$?--><template id="B:0"></template><p>wait <!--$-->inner<!--/$--></p><!--/$--><footer>End</footer></main>
       <div hidden id="S:0"><ul><!--$?--><template id="B:1"></template><li>wait</li><!--/$--></ul></div><script>$RC=function(b,s){};$RC("B:0","S:0")</script>
       <div hidden id="S:1"><li>one</li><li>two</li></div><script>$RC("B:1","S:1")</script>`
    );
    expect(shown(document)).toBe('<h1>Title</h1><ul><li>one</li><li>two</li></ul><footer>End</footer>');
    expect(document.querySelector('[hidden]')).toBeNull();
  });

  it('fills the gaps inside a part', () => {
    const document = finished(
      `<main><p>a</p><template id="P:1"></template><p>c</p></main>
       <div hidden id="S:1"><p>b</p></div><script>$RS=function(a,b){};$RS("S:1","P:1")</script>`
    );
    expect(shown(document)).toBe('<p>a</p><p>b</p><p>c</p>');
  });

  it('brings the styles of a part along, each once', () => {
    const document = finished(
      `<main><!--$?--><template id="B:0"></template>wait<!--/$--><!--$?--><template id="B:1"></template>wait<!--/$--></main>
       <div hidden id="S:0"><b>x</b></div><script>$RR("B:0","S:0",[["/a.css?v=1\\u0026w=2","next"],["/b.css","next"]])</script>
       <div hidden id="S:1"><i>y</i></div><script>$RR("B:1","S:1",[["/b.css"]])</script>`
    );
    expect(shown(document)).toBe('<b>x</b><i>y</i>');
    const sheets = [...document.querySelectorAll('link[rel=stylesheet]')];
    expect(sheets.map((link) => link.getAttribute('href'))).toEqual(['/a.css?v=1&w=2', '/b.css']);
  });

  it('leaves the placeholder of a part that never came', () => {
    const document = finished(
      `<main><!--$?--><template id="B:0"></template><p>Loading</p><!--/$--></main>
       <div hidden id="S:9">other</div><script>$RX("B:0","digest");$RC("B:7","S:9")</script>`
    );
    expect(shown(document)).toContain('<p>Loading</p>');
    expect(document.body.textContent).not.toContain('other');
  });
});
