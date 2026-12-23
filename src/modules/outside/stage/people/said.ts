import type { HairStyle, TopKind, Traits } from './looks';

/** What the words about somebody's looks fix: 'the teller at the left window, in a navy blazer' wears one, and it is navy. */
export interface Said {
  top?: TopKind;
  topColor?: string;
  bottom?: Traits['bottom'];
  bottomColor?: string;
  hair?: string;
  hairStyle?: HairStyle;
  beard?: Traits['beard'];
  glasses?: Traits['glasses'];
  tie?: string;
  apron?: string;
}

const COLOURS: [RegExp, string][] = [
  [/navy|dark[ -]blue|midnight/, '#22304a'],
  [/light[ -]blue|pale[ -]blue|sky[ -]blue|baby[ -]blue/, '#a9c3dc'],
  [/blue|denim/, '#3f648f'],
  [/burgundy|maroon|wine|crimson/, '#64242f'],
  [/red|scarlet/, '#a3332f'],
  [/olive/, '#676a41'],
  [/teal|turquoise/, '#2f7274'],
  [/dark[ -]green|forest[ -]green/, '#2f4a39'],
  [/green/, '#4a7a58'],
  [/mustard|ochre/, '#bb8d2f'],
  [/yellow|gold(?:en)?/, '#d8ad3f'],
  [/orange|rust/, '#c46a34'],
  [/purple|violet|lilac|lavender/, '#6b5388'],
  [/pink|rose/, '#d99aa8'],
  [/cream|ivory|off[ -]white/, '#ece4d0'],
  [/white/, '#f0f0ec'],
  [/charcoal|dark[ -]gr[ea]y/, '#3a3d42'],
  [/gr[ea]y|silver/, '#83888f'],
  [/black/, '#1f2024'],
  [/beige|tan|khaki|camel|sand/, '#c4ae86'],
  [/brown|chocolate/, '#6b4a34']
];
const HAIR: [RegExp, string][] = [
  [/blond|blonde|fair/, '#c9a468'],
  [/red|ginger|auburn|copper/, '#a4512b'],
  [/white|silver/, '#dcdad5'],
  [/gr[ea]y(?:ing)?/, '#a5a29c'],
  [/black|dark/, '#1a1513'],
  [/brown|brunette|chestnut/, '#5b3b26']
];
const TOPS: [RegExp, TopKind][] = [
  [/t-?shirt|tee|jersey|polo(?: shirt)?|vest|tank top/, 'tshirt'],
  [/hoodie|sweatshirt|tracksuit|track top/, 'hoodie'],
  [/sweater|jumper|cardigan|pullover|turtleneck|knit(?:wear)?/, 'sweater'],
  [/blouse/, 'blouse'],
  [/lab coat|overcoat|raincoat|trench ?coat|coat/, 'coat'],
  [/suit/, 'jacket'],
  [/blazer|jacket|waistcoat/, 'blazer'],
  [/shirt/, 'shirt']
];

const first = <T>(list: [RegExp, T][], text: string): T | undefined =>
  list.find(([word]) => new RegExp(`\\b(?:${word.source})\\b`).test(text))?.[1];
/** The words in front of the thing that belong to it: 'pale blue short-sleeved' of 'by the red door in a pale blue ... shirt'. */
const inFront = (thing: RegExp, text: string): string | undefined =>
  new RegExp(`((?:[a-z-]+ ){0,4})\\b(?:${thing.source})s?\\b`)
    .exec(text)?.[1]
    .split(/\b(?:in|with|wearing|and|under|over|his|her|their|its|a|an|the)\b/)
    .at(-1);

export function saidOf(words = ''): Said {
  const text = words
    .toLowerCase()
    .replace(/-haired\b/g, ' hair')
    .replace(/[,;.]/g, ' , ')
    .replace(/\s+/g, ' ');
  const said: Said = {};
  const garment = TOPS.find(([word]) => new RegExp(`\\b(?:${word.source})s?\\b`).test(text));
  if (garment && !/\b(suitcase|coat rack|coat check)\b/.test(text)) {
    said.top = garment[1];
    const colour = first(COLOURS, inFront(garment[0], text) ?? '');
    if (colour) said.topColor = colour;
    if (garment[1] === 'jacket' && colour) said.bottomColor = colour;
  }
  const lower = /dress|skirt|trousers|pants|jeans|slacks|chinos|shorts/;
  const under = new RegExp(`\\b(${lower.source})\\b`).exec(text)?.[1];
  if (under && !/\bdress (shirt|code|shop)/.test(text)) {
    said.bottom = under === 'dress' ? 'dress' : under === 'skirt' ? 'skirt' : 'trousers';
    const colour = first(COLOURS, inFront(new RegExp(under), text) ?? '');
    if (colour) said.bottomColor = colour;
    // A dress is one piece.
    if (under === 'dress' && colour) said.topColor = colour;
  }
  const hair = inFront(/hair|curls|braids|ponytail|bun|locs|dreadlocks|beard|moustache|mustache/, text);
  if (hair) said.hair = first(HAIR, hair);
  if (/\bbald\b|shaved head/.test(text)) said.hairStyle = 'bald';
  else if (/\b(dread)?locs|dreadlocks|dreads|braids|braided\b/.test(text)) said.hairStyle = 'locs';
  else if (/\bponytail\b/.test(text)) said.hairStyle = 'ponytail';
  else if (/\b(hair )?bun\b/.test(text) && !/\bbuns\b/.test(text)) said.hairStyle = 'bun';
  else if (/\bafro\b/.test(text)) said.hairStyle = 'afro';
  else if (/\b(curls|curly)\b/.test(text)) said.hairStyle = 'curly';
  else if (/\blong( [a-z]+)? hair\b/.test(text)) said.hairStyle = 'long';
  else if (/\b(short|cropped)( [a-z]+)? hair\b/.test(text)) said.hairStyle = 'crop';
  if (/clean-?shaven/.test(text)) said.beard = 'none';
  else if (/\bstubble\b/.test(text)) said.beard = 'stubble';
  else if (/\bmou?stache\b/.test(text)) said.beard = 'moustache';
  else if (/\b(short|trimmed|neat)( [a-z]+)? beard\b/.test(text)) said.beard = 'short';
  else if (/\bbeard(ed)?\b/.test(text)) said.beard = 'full';
  if (/\b(sun)?glasses|spectacles\b/.test(text)) said.glasses = /\bround\b/.test(text) ? 'round' : 'square';
  const apron = inFront(/apron/, text);
  if (apron) said.apron = first(COLOURS, apron);
  const tie = inFront(/tie/, text);
  if (tie !== undefined) said.tie = first(COLOURS, tie) ?? '#5a2328';
  return said;
}
