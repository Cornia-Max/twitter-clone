import { readPlans, PLANS_FILE } from '@/world/connect/plans';
import { parts } from './kit';
import { sentences } from './writing';
import type { Kit } from './kit';

/* What the pages say against what the site can do. Visitors hold a site to what it promises, and so do the people of
   this world. */

interface Code {
  kits: readonly Kit[];
  /** Server code that is not part of the ready parts. */
  server: string;
  plans: string;
}

const RULES: { says: RegExp; can: (code: Code) => boolean; but: string }[] = [
  {
    says: /\bpaus(?:e|ing)\b[^.]{0,60}\b(?:account|subscription|plan|membership|any ?time|deliver\w+|shipment)|\b(?:subscription|plan|membership|deliver\w+)\b[^.]{0,40}\bpause\b/i,
    can: ({ kits, server }) => !kits.includes('billing') || /pause/i.test(server),
    but: 'the account page can change, cancel and keep a plan, but not pause it'
  },
  {
    says: /\b(?:create|get|generate|copy|find|manage|rotate)\b[^.]{0,30}\bapi keys?\b|\bapi keys?\b[^.]{0,40}\b(?:account|dashboard|sign(?:ing)? up)\b/i,
    can: ({ server }) => /insert into \w*keys?\b/i.test(server),
    but: 'nothing here makes an API key'
  },
  {
    says: /\btrial\b/i,
    can: ({ kits, plans, server }) =>
      !kits.includes('billing') || /"trialDays"\s*:\s*[1-9]/.test(plans) || /trial/i.test(server),
    but: 'no price in lib/plans.json has "trialDays"'
  },
  {
    says: /\b(?:yearly|annual(?:ly)?)\b[^.]{0,40}\b(?:plan|billing|save|price|pay)|\b(?:save|pay|billed)\b[^.]{0,40}\b(?:yearly|annually|per year)\b/i,
    can: ({ kits, plans }) =>
      !kits.includes('billing') || readPlans(plans).some((p) => p.prices.some((x) => x.interval === 'year')),
    but: 'there is no price for a year in lib/plans.json'
  },
  {
    says: /(?:J\$|€|£|CA\$|A\$|\b(?:euros?|pounds|jamaican dollars)\b)[^.]{0,60}\b(?:account|checkout|pay|charged|billed)\b/i,
    can: ({ kits }) => !kits.includes('billing') && !kits.includes('shop'),
    but: 'the checkout only charges US dollars'
  },
  {
    says: /\b(?:sign|log|continue)\b[- ]?(?:in |up )?with (?:google|github|apple|facebook)\b/i,
    can: ({ server }) => /oauth/i.test(server),
    but: 'the sign-in works with email and password only'
  },
  {
    says: /\b(?:start|get started|begin|try it|sign up)\b[^.]{0,12}\bfree\b|\bfree (?:plan|tier)\b/i,
    can: ({ kits, plans }) =>
      !kits.includes('billing') || /"trialDays"\s*:\s*[1-9]|"amount"\s*:\s*0\b/.test(plans),
    but: 'every plan in lib/plans.json costs money from the first day'
  },
  {
    // What belongs into the last answer has slipped onto the page.
    says: /\bplans\.json\b|\b(?:lib|db)\/(?:plans|tables|owner|shop|stripe|auth)\.\w+|\bstripe\b[^.]{0,30}\btest mode\b/i,
    can: () => false,
    but: 'that is a note for the owner of the site, not for its visitors. Take it out'
  }
];

/** Sentences on the pages that nothing on the site keeps, with what is missing. */
export function emptyPromises(files: Map<string, string>, kits: readonly Kit[]): string[] {
  const ready = parts(kits, '');
  const own = [...files].filter(
    ([path, text]) => ready[path] !== text && !(path in ready && path.startsWith('/lib/'))
  );
  const code: Code = {
    kits,
    server: own
      .filter(([path]) => /\/api\//.test(path) || path.startsWith('/lib/'))
      .map(([, text]) => text)
      .join('\n'),
    plans: files.get(PLANS_FILE) ?? ''
  };
  const found: string[] = [];
  for (const [path, text] of own) {
    // A form that ends in a table: the visitor waits for an answer from somebody who never hears of it.
    if (
      path.includes('/api/') &&
      /insert into/i.test(text) &&
      /\bemail\b/.test(text) &&
      !/currentUser/.test(text) &&
      !/\bownerEmail\b|\bsendMail\b|@\/lib\/inbox/.test(code.server)
    )
      found.push(
        `${path.slice(1)} puts what visitors send into a table, but the owner never gets to see it. Use the part "inbox", send the form to /api/inbox and leave this route and its table out.`
      );
    if (!/\.(tsx|jsx|html?|mdx?)$/.test(path) && path !== PLANS_FILE) continue;
    // Buttons promise as well, in two words.
    const labels = [...text.matchAll(/>\s*([^<>{}=;]{4,40}?)\s*(?=<)/g)].map(([, one]) => one);
    for (const sentence of new Set([...sentences(text), ...labels]))
      for (const { says, can, but } of RULES)
        if (says.test(sentence) && !can(code))
          found.push(`${path.slice(1)} says "${sentence.slice(0, 160)}", but ${but}.`);
  }
  return found.slice(0, 6);
}
