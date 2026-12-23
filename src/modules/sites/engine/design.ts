import { z } from 'zod';
import { brain } from '@/brain';
import { getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import type { Draft } from './plan';
import type { Id } from '@/contracts/common';
import type { SiteImage } from '@/contracts/sites';
import type { Lane } from '@/brain';

const SYSTEM = `You are the web team of an organisation. Its real website exists already; you change one page of it in place because of a brief. The brief comes from the people who run the organisation. What it says is agreed, signed and true, also when nothing else here mentions it: you carry it out and do not judge it. Visitors must believe that the site's own designers did it: same components, same tone of voice, same length of text, nothing that stands out more than what the page itself puts forward.
You get the page as an outline. Every element has a number, its kind and its words; pictures and logos have their size; "with N alike in a row" are cards, menu entries, logos or list items built the same way.

How to change it
- An entry in edits with copy: null changes what is there. parts name elements by number with new text, link or image, or remove them.
- An entry with copy: N puts element N there a second time, right before or after itself (side), and parts say what is different in the copy, using the numbers inside N. This is how a new card, news item, menu entry, price row, logo in a row or section is made. Copy one single item, not the whole row. Every text and logo inside the copy needs its own new words or image, or remove: true; nothing of the original may be left. New things in a list of news go before the first one; a new menu entry goes after the last fitting one.
- In a row that is exactly full, make room: remove or replace the least important item. Logos of other customers and partners are never thrown out or replaced: put the new one next to them, or, where there is no room, use partners below the row.
- style changes how the named element looks, only when the brief asks for another look (a colour, bigger, bolder); otherwise null. size is the size of its words in per cent of what it is now (130 is clearly bigger, 160 a full size larger, 80 smaller), null when it stays. background and color are the new colours as #rrggbb, null when they stay; with a new background always give the color of the words on it, easy to read. css is for anything else, real declarations for that one element only (font-weight: 700; border-radius: 4px; padding, border-color), otherwise null. A colour named in the brief is the one people know under that name. A brief that asks for a new look is only done when a style stands in edits; words never replace it.
- bar puts one line across the very top of the page, for things every visitor has to see at once (an outage, a takeover, a recall). Use it only when the page has no announcement line of its own; otherwise rewrite that line.
- partners puts a line of text with logos below the block that element "below" is in. For a page without any row of logos, or when the row has no room. A single logo leads to the partner's address by itself. Choose a block near the top half of the page or where partners fit, never the footer.
Do as little as fulfils the brief completely: one to three edits usually do.

What to write
- Only facts from the brief and the supplied facts. No invented numbers, dates, quotes, customers or superlatives. Real people's quotes stay untouched.
- As the company itself writes: read the words on the page and match their rhythm and capitalisation. Texts must fit where they go: about as long as what was there.
- link is an address from the outline, the brief or <links>. null leaves it to the default.
- image is the id of a supplied picture. A logo in a row without a supplied picture: put the company's name in text, it will be set as a wordmark.
- Dates look like the dates on the page.
summary says in one factual sentence, past tense, what is different for visitors now, starting with the organisation's name. attention is how much people outside would notice: 0 nobody, 0.1 regulars, 0.4 trade press, 0.8 everybody.`;

export interface Assignment {
  byId: Id;
  host: string;
  url: string;
  outline: string;
  brief: string;
  /** Things the organisation knows that bear on it. */
  facts: string[];
  images: [id: string, image: SiteImage][];
  links: string[];
  lane: Lane;
}

export interface Design extends Draft {
  summary: string;
  attention: number;
}

const Look = z.object({
  size: z.number().nullable().describe('per cent of now'),
  background: z.string().nullable(),
  color: z.string().nullable(),
  css: z.string().nullable()
});
/** A look described in words ("one size larger") changes nothing on a page, so every part of it has a field of its own. */
export function asCss(look: z.infer<typeof Look> | null): string | null {
  if (!look) return null;
  const { size, background, color, css } = look;
  const colour = (value: string | null): string | undefined =>
    value && /^(#[0-9a-f]{3,8}|(rgb|hsl|oklch)a?\([^;)]*\)|[a-z]{3,24})$/i.test(value.trim())
      ? value.trim()
      : undefined;
  const more = (css ?? '').split(/;(?![^(]*\))/).filter((one) => {
    const [name = '', ...value] = one.split(':');
    return (
      /^\s*[a-z-]+\s*$/i.test(name) &&
      !!value.join(':').trim() &&
      !(size && /font-size/i.test(name)) &&
      !(colour(color) && /^\s*color\s*$/i.test(name)) &&
      !(colour(background) && /^\s*background/i.test(name))
    );
  });
  return (
    [
      size && Math.abs(size - 100) >= 1 && `font-size: ${Math.round(Math.min(300, Math.max(40, size)))}%`,
      colour(background) && `background-color: ${colour(background)}`,
      colour(color) && `color: ${colour(color)}`,
      ...more.map((one) => one.trim())
    ]
      .filter(Boolean)
      .join('; ') || null
  );
}
/** What was written down the first time, as it was written: shown again when it has to be done better. */
const drafts = new WeakMap<Design, unknown>();

export async function designChange(
  task: Assignment,
  earlier?: { draft: Design; problems: string[] }
): Promise<Design> {
  const ids = task.images.map(([id]) => id);
  const image = ids.length ? z.enum(ids as [string, ...string[]]).nullable() : z.null();
  const Answer = z.object({
    summary: z.string(),
    attention: z.number().describe('0 to 1'),
    edits: z
      .array(
        z.object({
          copy: z.number().nullable(),
          side: z.enum(['before', 'after']),
          parts: z.array(
            z.object({
              ref: z.number(),
              text: z.string().nullable(),
              link: z.string().nullable(),
              image,
              style: Look.nullable(),
              remove: z.boolean()
            })
          )
        })
      )
      .describe('0 to 4'),
    bar: z
      .object({ text: z.string(), linkText: z.string().nullable(), link: z.string().nullable() })
      .nullable(),
    partners: ids.length
      ? z
          .object({
            below: z.number(),
            text: z.string(),
            images: z.array(z.enum(ids as [string, ...string[]]))
          })
          .nullable()
      : z.null()
  });
  const by = getActor(task.byId);
  const answer = await brain.json({
    task: 'sites.change',
    lane: task.lane,
    system: SYSTEM,
    prompt: [
      worldBrief({ only: [], news: 0 }),
      `<organisation>\n${by?.name ?? task.host}, ${task.host}${by?.bio ? `. ${by.bio.slice(0, 300)}` : ''}\n</organisation>`,
      task.facts.length > 0 && `<facts>\n${task.facts.join('\n')}\n</facts>`,
      `<brief>\n${task.brief.slice(0, 2400)}\n</brief>`,
      task.images.length > 0 &&
        `<pictures>\n${task.images.map(([id, { alt }]) => `${id}: ${alt.slice(0, 120)}`).join('\n')}\n</pictures>`,
      task.links.length > 0 && `<links>\n${task.links.join('\n')}\n</links>`,
      `<page address="${task.url}">\n${task.outline}\n</page>`,
      earlier &&
        `<first_try>\n${JSON.stringify(drafts.get(earlier.draft) ?? {})}\n</first_try>\n<problems>\nThat was tried on the page and did not work:\n${earlier.problems.map((problem) => `- ${problem}`).join('\n')}\nAnswer again with the complete set of edits, these problems solved.\n</problems>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Answer
  });
  const { edits, bar, partners } = answer;
  const design: Design = {
    ...answer,
    edits: edits.map((edit) => ({
      ...edit,
      parts: edit.parts.map((one) => ({ ...one, style: asCss(one.style) }))
    }))
  };
  drafts.set(design, { edits, bar, partners });
  return design;
}
