import type { Flight, Props } from '../flight';
import { isRecord, recordsIn, textAt } from './sources';

/** What the buttons at the top of a model's page need. */
export interface ModelPage {
  /** The model of the page, as it stands in addresses. */
  slug: string;
  others: [slug: string, name: string, logo: string][];
  compare: { search: string; none: string };
  follow: { title: string; text: string; no: string };
  tokedex: { title: string; hint: string };
}

const TOKEDEX = 'Tokedex';
const QUICKSTART = 'https://tokedex.artificialanalysis.ai/gateway/quickstart';

export function modelPage(document: Document, flight: Flight): ModelPage | undefined {
  const propsOf = (component: string): Props =>
    (flight.read(flight.components().find(({ name }) => name === component)?.props) as Props | undefined) ??
    {};
  const [compare, follow, tokedex] = ['ReleaseCompareButton', 'FollowButton', 'RunInTokedexButton'].map(
    propsOf
  );
  const [words, asking, running] = [compare, follow, tokedex].map(({ messages }) =>
    isRecord(messages) ? messages : {}
  );
  if (!isRecord(compare.currentRelease)) return undefined;

  // Until its script knows who is there the button is grey.
  const button = document.querySelector('button[aria-busy=true][disabled]');
  button?.removeAttribute('disabled');
  button?.removeAttribute('aria-busy');

  const slug = textAt(compare.currentRelease, 'slug');
  const fill = (text: string): string =>
    text
      .replaceAll('{name}', textAt(follow, 'name'))
      .replaceAll('{tokedex}', TOKEDEX)
      .replaceAll('{model}', textAt(tokedex, 'modelName'));
  return {
    slug,
    others: recordsIn(compare.releases)
      .filter((release) => textAt(release, 'slug') !== slug)
      .sort((a, b) => textAt(b, 'releaseDate').localeCompare(textAt(a, 'releaseDate')))
      .map((release) => [
        textAt(release, 'slug'),
        textAt(release, 'name'),
        isRecord(release.creator) ? textAt(release.creator, 'logo') : ''
      ]),
    compare: { search: textAt(words, 'searchPlaceholder'), none: textAt(words, 'empty') },
    follow: {
      title: fill(textAt(asking, 'signInTitle')),
      text: fill(textAt(asking, 'signInDescription')),
      no: textAt(asking, 'notNow')
    },
    tokedex: {
      title: textAt(running, 'manualHeading'),
      hint: fill(textAt(running, 'manualHint'))
        .replace('<link>', `<a class="underline" href="${QUICKSTART}">`)
        .replace('</link>', '</a>')
    }
  };
}
