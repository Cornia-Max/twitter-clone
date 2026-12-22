import { Bench } from '@/os/bench';
import { clock } from '@/kernel/clock';
import { publishHeadline } from '@/world/headlines';
import { secrets } from '@/world/settings';
import { library, tabs } from '@/modules/chrome/engine/browser';
import { hn } from '@/modules/chrome/hn/state';
import { press } from '@/modules/chrome/press/state';
import { outlets, reporterFor } from '@/modules/chrome/press/outlets';
import { openTab } from '@/modules/chrome/engine/browser';
import chrome from '@/modules/chrome/module';
import google from '@/modules/google/module';
import web from '@/modules/web/module';
import type { ModuleDef } from '@/contracts/module';
import type { Article } from '@/modules/chrome/press/state';

const modules: ModuleDef[] = [chrome, web, google];
const HOUR = 3_600_000;

const TEXTS: Record<string, { title: string; dek: string; body: string; tags: string[] }> = {
  business: {
    title: 'Rivera Labs pays for its first cluster out of pocket',
    dek: 'The San Francisco company has no outside investors and rents by the hour.',
    body: 'Rivera Labs, a one-person company registered in Delaware, has rented eight accelerators to train a language model. The money came from the founder’s own account.\n\nThe rental runs by the hour. That keeps the bill small if the work stops early, and leaves the company without hardware to sell if it fails.\n\n## What is known\n\n- The company has no outside investors.\n- It has not published revenue.\n- The weights are promised under an open licence.\n\nThe company did not answer questions sent on Monday.',
    tags: ['Companies', 'AI']
  },
  tech: {
    title: 'One person, eight GPUs, zero uptime guarantees',
    dek: 'Rivera Labs launched a model and a status page on the same afternoon. The status page went first.',
    body: 'Give Rivera Labs credit for order of operations: the status page was up before the model was.\n\nThe model is small, the licence is open, and the demo fell over twice in the first hour. Both times it came back in under ten minutes, which is better than some companies with an office.\n\n> The model card says "not evaluated yet". That is more honest than most model cards.\n\nWe will keep the tab open.',
    tags: ['Launches', 'Outages']
  },
  ai: {
    title: 'A 1.2B model with no evals, and that is fine for now',
    dek: 'What the card says, what it leaves out, and what we would run first.',
    body: 'I read the card twice. Parameters, context length and licence are there. Data is one line. Evals are missing.\n\nThat is not a scandal. It is a first upload by one person, and it says plainly that nothing was measured.\n\nIf you want to help: run a held-out perplexity before anything else, then a contamination check.',
    tags: ['Models']
  },
  local: {
    title: 'Neighbor builds AI company from an apartment',
    dek: 'Alex Rivera’s Rivera Labs is registered to a home address.',
    body: 'A resident has founded a company that makes language software. It is called Rivera Labs, and for now it works from home.\n\nThe company rents its computers from a data center out of state.',
    tags: ['Business']
  },
  trade: {
    title: 'Hourly H100 demand from single-founder labs',
    dek: 'Rivera Labs rented one 8x node without a commitment.',
    body: 'A single 8x H100 node was rented by the hour by Rivera Labs, a new lab without reserved capacity.\n\nOperators that price on-demand nodes for bursts of days rather than months should expect more requests of this kind.',
    tags: ['Hardware', 'Markets']
  }
};

/**
 * `?press` fills the newsrooms with articles that were written here by hand, not by a model.
 * `?nokey` leaves the world without a Claude key. `?tabs` opens a few tabs.
 */
function seed(): void {
  const options = new URLSearchParams(location.search);
  if (options.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  Object.assign(window, { __chrome: { library, tabs, press, hn, openTab, publishHeadline } });
  if (options.has('press') && !press.get().articles.length) {
    const articles = outlets().map((outlet, i): Article => {
      const text = TEXTS[outlet.id];
      const author = reporterFor(outlet, text.title);
      return {
        id: `article_${outlet.id}`,
        kind: 'article',
        url: `https://${outlet.domain}/${text.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        outlet: outlet.name,
        outletDomain: outlet.domain,
        outletId: `outlet:${outlet.domain}`,
        authorId: author.id,
        byline: author.name,
        publishedAt: clock.now() - (i + 1) * 5 * HOUR,
        importance: 0.3,
        provenance: 'fictional',
        comments: [
          {
            id: `c1${outlet.id}`,
            seed: `reader:${outlet.id}:1`,
            name: 'Dana Whitfield',
            text: 'Who pays the power bill?',
            at: clock.now() - HOUR,
            likes: 12
          },
          {
            id: `c2${outlet.id}`,
            seed: `reader:${outlet.id}:2`,
            name: 'M. Okafor',
            text: 'It is in the second paragraph: by the hour.',
            at: clock.now() - HOUR / 2,
            likes: 4,
            replyTo: `c1${outlet.id}`
          }
        ],
        discussed: true,
        corrections: i
          ? undefined
          : [
              {
                at: clock.now() - HOUR,
                text: 'An earlier version said the company was registered in Nevada. It is registered in Delaware.'
              }
            ],
        ...text
      };
    });
    const real: Article = {
      ...articles[0],
      id: 'article_real',
      authorId: undefined,
      byline: '',
      outlet: 'Reuters',
      outletDomain: 'reuters.com',
      outletId: undefined,
      provenance: 'simulated',
      url: 'https://www.reuters.com/mirrorworld/rivera-labs-raises',
      title: 'Rivera Labs raises $40 million to train open models',
      body: '*Simulated article, written by AI for this game. Reuters did not publish this.*\n\nRivera Labs has raised $40 million, the company said on Tuesday.',
      comments: [],
      corrections: undefined
    };
    press.set((s) => void s.articles.push(...articles, real));
    hn.set((s) => {
      s.threads.push({
        id: 'hn_demo',
        title: 'Rivera Labs publishes a 1.2B model with open weights',
        url: articles[2].url,
        by: 'tarballer',
        at: clock.now() - 5 * HOUR,
        appeal: 0.95,
        facts: '',
        rounds: 1,
        comments: [
          {
            id: 'h1',
            seed: 'hn:1',
            by: 'tarballer',
            text: 'The licence file and the README disagree. Which one counts?',
            at: clock.now() - 4 * HOUR
          },
          {
            id: 'h2',
            seed: 'hn:2',
            by: 'ohm_law',
            text: 'The licence file. The README is marketing.',
            at: clock.now() - 3 * HOUR,
            parentId: 'h1'
          }
        ]
      });
    });
  }
  if (options.has('tabs') && tabs.get().tabs.length < 3) {
    openTab('https://www.google.com/search?q=transformer+architecture');
    openTab('https://en.wikipedia.org/wiki/Computer');
    openTab('https://news.ycombinator.com/');
  }
}

export default function ChromeBench(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
