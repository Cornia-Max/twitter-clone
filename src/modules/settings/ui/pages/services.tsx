import { Cell, Group, Page } from '../kit';

interface Service {
  who: string;
  hosts: string;
  sees: string;
}

/** Asked by the browser itself: these see the player's address on the internet, like any website does. */
export const DIRECT: Service[] = [
  {
    who: 'Anthropic',
    hosts: 'api.anthropic.com',
    sees: 'Your key and the texts Claude needs to answer: posts, messages, names, your city, what has happened.'
  },
  {
    who: 'Where mirrored posts and pages come from',
    hosts: 'x.com, publishers, companies, Wikimedia and others',
    sees: 'That their pictures and videos are loaded. Never from which page or by whom.'
  },
  {
    who: 'OpenFreeMap',
    hosts: 'tiles.openfreemap.org',
    sees: 'Which part of the map you look at, in Maps, on property pages and in town.'
  },
  {
    who: 'OSRM and FOSSGIS',
    hosts: 'router.project-osrm.org, routing.openstreetmap.de',
    sees: 'Start and end of a route.'
  },
  {
    who: 'YouTube',
    hosts: 'www.youtube-nocookie.com, i.ytimg.com',
    sees: 'Which video you play. It may show its own advertising.'
  },
  {
    who: 'Google Fonts',
    hosts: 'fonts.googleapis.com, fonts.gstatic.com',
    sees: 'Which typefaces a site you visit or build uses.'
  },
  {
    who: 'Picsum, DiceBear and Random User',
    hosts: 'picsum.photos, api.dicebear.com, randomuser.me',
    sees: 'That profile pictures of invented people are loaded.'
  },
  {
    who: 'jsDelivr, esm.sh and unpkg',
    hosts: 'cdn.jsdelivr.net, data.jsdelivr.com, esm.sh, unpkg.com',
    sees: 'Which programming languages and packages you run or build with.'
  },
  {
    who: 'PyPI',
    hosts: 'files.pythonhosted.org',
    sees: 'Which Python packages you install.'
  },
  {
    who: 'Hugging Face',
    hosts: 'huggingface.co, datasets-server.huggingface.co',
    sees: 'Which models and datasets your own programs download.'
  },
  {
    who: 'Google Public DNS',
    hosts: 'dns.google',
    sees: 'Domain names you check or look up.'
  },
  {
    who: 'Wikipedia, Wikidata and Wikimedia Commons',
    hosts: 'en.wikipedia.org, www.wikidata.org, query.wikidata.org, commons.wikimedia.org',
    sees: 'What you type into the search box of the browser, which companies and governments are looked up, and what kind of photo a post or article needs.'
  },
  {
    who: 'Stack Overflow',
    hosts: 'api.stackexchange.com',
    sees: 'What you type into the search box of the browser.'
  }
];

/** Asked by the app's server, which passes on the question and nothing about who asks. */
const RELAYED: Service[] = [
  {
    who: 'FxEmbed, vxTwitter and X',
    hosts: 'api.fxtwitter.com, api.vxtwitter.com, syndication.twitter.com, api.x.com',
    sees: 'Which profiles and posts to fetch. X itself only gets a search if you entered a token.'
  },
  {
    who: 'News',
    hosts: 'BBC, The New York Times, The Guardian, NPR, Google News, Hacker News and others',
    sees: 'That their public feeds and articles are read.'
  },
  {
    who: 'Search',
    hosts: 'www.bing.com, en.wikipedia.org, suggestqueries.google.com, icons.duckduckgo.com',
    sees: 'What you type into the search box of the browser.'
  },
  {
    who: 'Hugging Face, GitHub, OpenRouter, Epoch AI, Artificial Analysis and LiveBench',
    hosts:
      'huggingface.co, github.com, ungh.cc, openrouter.ai, epoch.ai, artificialanalysis.ai, livebench.ai',
    sees: 'Which models, repositories, prices and benchmark results are shown.'
  },
  {
    who: 'Packages and images',
    hosts: 'pypi.org, api.anaconda.org, registry.npmjs.org, hub.docker.com, api.launchpad.net',
    sees: 'What you install on your machines and which images they start.'
  },
  {
    who: 'Google Play, YouTube and Discord',
    hosts: 'play.google.com, www.youtube.com, returnyoutubedislikeapi.com, discord.com',
    sees: 'Which app, video or public server invite is shown.'
  },
  {
    who: 'Registers, jobs and exchange rates',
    hosts: 'api.gleif.org, the registries of domain names, boards-api.greenhouse.io, open.er-api.com',
    sees: 'Which company, domain name, employer or currency is looked up.'
  },
  {
    who: 'Weather and nature',
    hosts: 'open-meteo.com, weather.gov, api.met.no, nhc.noaa.gov, earthquake.usgs.gov, api.bigdatacloud.net',
    sees: 'The coordinates of your city.'
  },
  {
    who: 'OpenStreetMap',
    hosts: 'nominatim.openstreetmap.org, photon.komoot.io',
    sees: 'Places and shops you search for.'
  },
  {
    who: 'Markets',
    hosts: 'finance.yahoo.com, nasdaqtrader.com, cnbc.com',
    sees: 'Which share prices are shown.'
  },
  {
    who: 'Tenor',
    hosts: 'tenor.com',
    sees: 'What you search for among the GIFs.'
  },
  {
    who: 'Picture archives',
    hosts:
      'The Met, Art Institute of Chicago, Cleveland Museum of Art, Wellcome Collection, NASA, Library of Congress, Flickr Commons, Openverse',
    sees: 'What kind of picture a post needs.'
  },
  {
    who: 'Any website you open',
    hosts: 'The address you type or tap',
    sees: 'A visit by a server, without cookies and without your address on the internet.'
  }
];

const List = ({ items }: { items: Service[] }): React.JSX.Element => (
  <>
    {items.map(({ who, hosts, sees }) => (
      <Cell key={who}>
        <h2 className='text-[16px] leading-[22px]'>{who}</h2>
        <p className='mt-0.5 text-[14px] leading-[20px] text-(--m-sub)'>{sees}</p>
        <p className='mt-1 text-[12px] leading-[17px] [overflow-wrap:anywhere] text-(--m-sub) opacity-80'>
          {hosts}
        </p>
      </Cell>
    ))}
  </>
);

export function ServicesPage(): React.JSX.Element {
  return (
    <Page title='Outside services'>
      <Group
        title='Asked by your browser'
        note='They see your address on the internet, as any website does. Apart from Anthropic, none of them learns who you are in here.'
      >
        <List items={DIRECT} />
      </Group>
      <Group
        title='Asked by this app’s server for you'
        note='They see the server, not you. Answers are kept there for a while and shared by everyone, without who asked.'
      >
        <List items={RELAYED} />
      </Group>
      <Group title='Only if you do it'>
        <Cell className='text-[14px] leading-[21px] text-(--m-sub)'>
          Code you run in the terminal, a notebook or a site you build can fetch any address you give it.
          Links marked with an arrow leave the simulation and open the real page.
        </Cell>
      </Group>
    </Page>
  );
}
