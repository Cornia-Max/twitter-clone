import { clock, DAY } from '@/kernel/clock';
import { changes, READ_ON } from './index';

const SOURCE = 'https://query.wikidata.org/sparql';
// The order is ours: left to itself the service looks at every person alive first and gives up after a minute.
const QUERY = `SELECT ?iso ?role ?pLabel ?start ?x WHERE {
  hint:Query hint:optimizer "None".
  ?c wdt:P31 wd:Q3624078; wdt:P297 ?iso.
  { ?c p:P35 ?s. ?s ps:P35 ?p. BIND("s" AS ?role) } UNION { ?c p:P6 ?s. ?s ps:P6 ?p. BIND("g" AS ?role) }
  ?s pq:P580 ?start. FILTER(?start > "${READ_ON}T00:00:00Z"^^xsd:dateTime)
  FILTER NOT EXISTS { ?s pq:P582 [] } FILTER NOT EXISTS { ?s wikibase:rank wikibase:DeprecatedRank }
  FILTER NOT EXISTS { ?p wdt:P570 [] }
  OPTIONAL { ?p wdt:P2002 ?x }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}`;

type Row = Record<string, { value?: string } | undefined>;

/** Anybody can edit the source: a label that is a sentence instead of a name is left where it is. */
const NAME =
  /^(?:\p{Lu}[\p{L}'’.-]*|bin|bint|al|el|de|da|do|dos|van|von|der|den|di|la|le|y|e)(?:[ -](?:\p{Lu}[\p{L}'’.-]*|bin|bint|al|el|de|da|do|dos|van|von|der|den|di|la|le|y|e)){1,5}$/u;

export function readChanges(rows: Row[], now: number): ReturnType<typeof changes.get>['leaders'] {
  const found = new Map<string, ReturnType<typeof changes.get>['leaders'][number]>();
  for (const { iso, role, pLabel, start, x } of rows) {
    const since = start?.value?.slice(0, 10) ?? '';
    const name = pLabel?.value ?? '';
    if (!iso?.value || !NAME.test(name) || !since || Date.parse(since) > now) continue;
    const side = role?.value === 'g' ? 'g' : 's';
    const key = `${iso.value}:${side}`;
    if ((found.get(key)?.since ?? '') < since)
      found.set(key, { country: iso.value, role: side, name, handle: x?.value ?? '', since });
  }
  return [...found.values()];
}

let asking = false;
/** Who came into office since the list was made. Every few days, when somebody looks for a government. By the real clock. */
export async function refreshGovernments(): Promise<void> {
  const now = Date.now();
  if (asking || now - changes.get().at < 3 * DAY || typeof navigator === 'undefined' || !navigator.onLine)
    return;
  asking = true;
  try {
    const answer = await fetch(`${SOURCE}?format=json&query=${encodeURIComponent(QUERY)}`, {
      headers: { Accept: 'application/sparql-results+json' }
    });
    if (!answer.ok) throw new Error(String(answer.status));
    const { results } = (await answer.json()) as { results?: { bindings?: Row[] } };
    const leaders = readChanges(results?.bindings ?? [], clock.now());
    changes.set((s) => void Object.assign(s, { at: now, leaders }));
  } catch {
    // The built-in list stands; asked again tomorrow.
    changes.set((s) => void (s.at = now - 2 * DAY));
  } finally {
    asking = false;
  }
}
