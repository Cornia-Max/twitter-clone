/* What the usual licences allow and ask for. Only conditions that code can check in the files are looked at. */

export type Condition =
  /** Keep the copyright line and the licence text, or name the author. */
  | 'attribution'
  /** Give what is made from it under the same licence. */
  | 'share-alike'
  | 'non-commercial'
  | 'no-derivatives'
  /** Nobody may use it without asking. */
  | 'reserved';

export interface Licence {
  id: string;
  name: string;
  conditions: Condition[];
}

const LICENCES: [test: RegExp, id: string, name: string, conditions: Condition[]][] = [
  [/creative ?commons.*zero|\bcc0(?:-1\.0)?\b/, 'cc0', 'CC0', []],
  [/\bunlicense\b|released into the public domain/, 'unlicense', 'The Unlicense', []],
  [
    /\bcc-by-nc-nd\b|attribution-noncommercial-noderivatives/,
    'cc-by-nc-nd',
    'CC BY-NC-ND',
    ['attribution', 'non-commercial', 'no-derivatives']
  ],
  [
    /\bcc-by-nc-sa\b|attribution-noncommercial-sharealike/,
    'cc-by-nc-sa',
    'CC BY-NC-SA',
    ['attribution', 'non-commercial', 'share-alike']
  ],
  [/\bcc-by-nc\b|attribution-noncommercial/, 'cc-by-nc', 'CC BY-NC', ['attribution', 'non-commercial']],
  [/\bcc-by-nd\b|attribution-noderivatives/, 'cc-by-nd', 'CC BY-ND', ['attribution', 'no-derivatives']],
  [/\bcc-by-sa\b|attribution-sharealike/, 'cc-by-sa', 'CC BY-SA', ['attribution', 'share-alike']],
  [/\bcc-by\b|creative commons attribution/, 'cc-by', 'CC BY', ['attribution']],
  [/affero general public license|\bagpl/, 'agpl', 'GNU AGPL', ['attribution', 'share-alike']],
  [/lesser general public license|\blgpl/, 'lgpl', 'GNU LGPL', ['attribution']],
  [/gnu general public license|\bgpl(?:v|-)?[23]?/, 'gpl', 'GNU GPL', ['attribution', 'share-alike']],
  [/mozilla public license|\bmpl-?2/, 'mpl', 'MPL 2.0', ['attribution']],
  [/llama (?:[\d.]+ )?community license|\bllama[\d.]*$/, 'llama', 'Llama Community License', ['attribution']],
  [/gemma terms of use|^gemma$/, 'gemma', 'Gemma Terms of Use', ['attribution']],
  [/apache license|\bapache-?2/, 'apache', 'Apache 2.0', ['attribution']],
  [/permission is hereby granted, free of charge|\bmit(?: license)?\b/, 'mit', 'MIT', ['attribution']],
  [/redistribution and use in source and binary forms|\bbsd\b/, 'bsd', 'BSD', ['attribution']],
  [/permission to use, copy, modify, and\/or distribute|\bisc\b/, 'isc', 'ISC', ['attribution']],
  [/openrail/, 'openrail', 'OpenRAIL', ['attribution']],
  [/all rights reserved|proprietary/, 'reserved', 'All rights reserved', ['reserved']]
];

/** From the text of a LICENSE file or from an identifier like 'cc-by-nc-4.0'. Undefined when nobody can tell. */
export function licenceOf(text: string | undefined): Licence | undefined {
  const clean = text?.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!clean || /^(?:other|unknown|none)$/.test(clean)) return undefined;
  const found = LICENCES.find(([test]) => test.test(clean));
  return found && { id: found[1], name: found[2], conditions: found[3] };
}

export interface Reuse {
  original: Licence | undefined;
  /** Licence the copy gives itself. */
  own?: Licence;
  /** The copy still names the author or carries their notice. */
  credited: boolean;
  /** Money is made with it. */
  commercial: boolean;
}

/** What was broken, in words. Empty: the licence allows what was done. Without a licence nothing is allowed. */
export function brokenBy({ original, own, credited, commercial }: Reuse): string[] {
  if (!original) return ['the original has no licence, so nobody may copy it without asking'];
  if (original.conditions.includes('reserved'))
    return ['the original says "all rights reserved": nobody may copy it without asking'];
  const asked = original.conditions;
  return [
    asked.includes('attribution') &&
      !credited &&
      `${original.name} asks for the copyright notice or the author's name, and neither is there`,
    asked.includes('share-alike') &&
      own?.id !== original.id &&
      `${original.name} asks that it stays under the same licence, and ${own ? `it is under ${own.name}` : 'it has no licence'}`,
    asked.includes('non-commercial') && commercial && `${original.name} forbids making money with it`
  ].filter((item): item is string => !!item);
}
