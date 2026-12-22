import { describe, expect, it } from 'vitest';
import { openDocument } from '../dom';
import { readFlight } from './flight';

const note = 'Höher ist besser – 65 €';
const rows = [
  '1:"$Sreact.fragment"\n',
  '2:I["811",["/a.js"],"BarChart"]\n',
  '3:I["812",["/b.js"],"$7"]\n',
  ':HL["/fonts/a.woff2","font"]\n',
  `4:T${Buffer.byteLength(note).toString(16)},${note}`,
  '5:["$","$L3",null,{"label":"second","data":"$6"}]\n',
  '6:[{"name":"Alpha 2","value":65,"price":"$$0.97","maker":{"name":"Lab"}},{"name":"Beta","value":"$undefined","maker":"$6:0:maker"}]\n',
  '7:"LineChart"\n',
  '8:[["page",["$","div",null,{"children":[["$","$L2",null,{"note":"$4","data":"$6"}],"$L5"]}]]]\n',
  '0:{"tree":"$Q8"}\n'
].join('');

/** The rows cut in the middle of whatever is there, as the real thing comes. */
const pageOf = (text: string, cut = 41): Document => {
  const pieces = text.match(new RegExp(`[\\s\\S]{1,${cut}}`, 'g')) ?? [];
  const scripts = pieces.map((piece) => `<script>self.__next_f.push(${JSON.stringify([1, piece])})</script>`);
  return openDocument(
    `<html><body><script>(self.__next_f=self.__next_f||[]).push([0])</script>${scripts.join('')}</body></html>`
  );
};

describe('readFlight', () => {
  it('finds the components of a page in order, by the names they are exported under', () => {
    expect(
      readFlight(pageOf(rows))!
        .components()
        .map(({ name }) => name)
    ).toEqual(['BarChart', 'LineChart']);
  });

  it('follows references, unescapes dollar signs and keeps texts whole', () => {
    const flight = readFlight(pageOf(rows))!;
    const [bars, line] = flight
      .components()
      .map(({ props }) => flight.read(props) as Record<string, unknown>);
    expect(bars.note).toBe(note);
    expect(bars.data).toEqual([
      { name: 'Alpha 2', value: 65, price: '$0.97', maker: { name: 'Lab' } },
      { name: 'Beta', value: undefined, maker: { name: 'Lab' } }
    ]);
    expect(line).toEqual({ label: 'second', data: bars.data });
  });

  it('looks only below the place it is asked about', () => {
    const flight = readFlight(pageOf(rows))!;
    expect(flight.components('$L5').map(({ name }) => name)).toEqual(['LineChart']);
  });

  it('gives up on a reference that leads back to itself', () => {
    const flight = readFlight(pageOf('0:{"a":"$1"}\n1:{"b":"$0"}\n'))!;
    expect(flight.read('$0')).toEqual({ a: { b: undefined } });
  });

  it('has nothing to say about other pages', () => {
    expect(readFlight(openDocument('<p>Hello</p><script>let a = 1</script>'))).toBeUndefined();
  });
});
