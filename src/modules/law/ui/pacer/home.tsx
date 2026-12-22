import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Menu as MenuIcon, Minus, Plus, Search, X } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { signOut, useAccount } from '@/world/accounts';
import { Menu } from '@/ui/menu';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { feesAt, payQuarter, quarters } from '../../engine/pacer';
import { law } from '../../engine/state';
import { PacerLogo } from '../marks';
import { routeOf, visit } from '../route';
import styles from '../law.module.css';
import { CardIcon, FileIcon, InfoIcon, ScaleIcon } from './icons';
import { Flag, SignInIcon } from './frame';
import type { SurfaceProps } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';
import type { ReactNode } from 'react';

const LOGIN = 'https://pacer.login.uscourts.gov/csologin/login.jsf';
const REGISTER = 'https://pacer.login.uscourts.gov/register';
const PCL = 'https://pcl.uscourts.gov/';

type Link = [name: string, to: string];
const MENU: { name: string; to?: string; links?: Link[] }[] = [
  {
    name: 'Register for an Account',
    links: [
      ['Case Search Only', REGISTER],
      ['Non-attorney Filers', REGISTER]
    ]
  },
  {
    name: 'Find a Case',
    links: [
      ['Search by Specific Court', '/find-case'],
      ['Search by National Index', PCL]
    ]
  },
  {
    name: 'File a Case',
    links: [
      ['How to File a Case', '/file-case'],
      ['Court CM/ECF Lookup', '/file-case/court-cmecf-lookup']
    ]
  },
  {
    name: 'My Account & Billing',
    links: [
      ['Manage My Account Login', LOGIN],
      ['Billing', '/my-account-billing']
    ]
  },
  { name: 'Pricing', to: '/pricing' },
  {
    name: 'Help',
    links: [
      ['Frequently Asked Questions', '/help/faqs'],
      ['Contact Us', '/help']
    ]
  }
];

const CARDS: { title: string; text: string; icon: typeof ScaleIcon; links: Link[] }[] = [
  {
    title: 'Search for a Case',
    text: 'Learn options to find case information.',
    icon: ScaleIcon,
    links: [
      ['Search by Specific Court', '/find-case'],
      ['Search by National Index', PCL]
    ]
  },
  {
    title: 'Filing Electronically',
    text: 'Find court specific information to help you file a case electronically and developer resources.',
    icon: FileIcon,
    links: [
      ['How to File a Case', '/file-case'],
      ['Court CM/ECF Lookup', '/file-case/court-cmecf-lookup']
    ]
  },
  {
    title: 'Manage Your Account',
    text: 'Create a PACER account or log in to manage your account and pay a bill.',
    icon: CardIcon,
    links: [
      ['Manage My Account Login', LOGIN],
      ['Billing', '/my-account-billing'],
      ['Forgot Username or Password?', 'https://pacer.login.uscourts.gov/forgot?what=password']
    ]
  },
  {
    title: 'Sign up for an Account',
    text: 'Register for a PACER account to begin searching for or filing federal court records online.',
    icon: InfoIcon,
    links: [
      ['Case Search Only', REGISTER],
      ['Non-attorney Filers', REGISTER]
    ]
  }
];

const faqs = (now: number): [string, string][] => {
  const { page, cap, waived } = feesAt(now);
  return [
    [
      'What is PACER?',
      'PACER (Public Access to Court Electronic Records) is a service that provides electronic public access to federal court records. It provides the public with instantaneous access to documents filed at all federal courts.'
    ],
    [
      'What if I cannot find the case I am looking for?',
      'Cases in state courts are not in PACER. Search the portal of the state court instead. A federal case that was filed today may take a day to reach the PACER Case Locator; look it up at the court itself.'
    ],
    [
      'How much does it cost to access documents using PACER?',
      `Access to case information costs ${usd(page)} per page. The cost for a single document is capped at ${usd(cap)}. If you accrue ${usd(waived)} or less of charges in a quarter, fees are waived. Court opinions are free of charge, and so is the first look at a document for the parties of a case.`
    ]
  ];
};

export default function PacerHome({ path, navigate }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const go = (to: string): void => (to.startsWith('http') ? visit(to) : navigate(to));
  const [page, detail] = parts;
  return (
    <div
      className={cn(
        styles.franklin,
        'light flex h-full flex-col overflow-y-auto bg-linear-to-b from-white to-[#f3f8fa] text-[#1b1b1b]'
      )}
    >
      <Head go={go} />
      {!page ? (
        <Front go={go} />
      ) : page === 'pricing' ? (
        <Pricing />
      ) : page === 'my-account-billing' ? (
        <Billing go={go} />
      ) : page === 'find-case' || detail === 'court-cmecf-lookup' ? (
        <Courts go={go} />
      ) : page === 'file-case' ? (
        <HowToFile go={go} />
      ) : page === 'search' ? (
        <SiteSearch go={go} words={query.get('q') ?? ''} />
      ) : page === 'policy-procedures' ? (
        <Policy />
      ) : (
        <Help />
      )}
      <Foot go={go} />
    </div>
  );
}

function Head({ go }: { go: (to: string) => void }): React.JSX.Element {
  const account = useAccount('pacer');
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  return (
    <header className='shrink-0'>
      <div className='flex h-7 items-center justify-between gap-2 bg-[#252f3e] px-4 text-white @5xl:px-[72px]'>
        <p className='flex min-w-0 items-center gap-2 text-[12px]'>
          <Flag className='h-[11px] w-4 shrink-0' />
          <span className='truncate'>An official website of the United States government</span>
          <SimMark provenance='simulated' />
        </p>
        <button
          className='flex shrink-0 items-center gap-1 text-[14px] underline'
          onClick={() => (account ? signOut('pacer') : go(LOGIN))}
        >
          <SignInIcon className='size-3.5' /> {account ? 'Log out' : 'Log in to...'}
        </button>
      </div>
      <button
        className={cn(
          styles.gavel,
          'flex h-[76px] w-full flex-col justify-center gap-1 px-4 text-left text-white @3xl:h-[108px] @3xl:flex-row @3xl:items-center @3xl:justify-start @3xl:gap-[17px] @5xl:px-[72px]'
        )}
        onClick={() => go('/')}
      >
        <PacerLogo className='h-8 w-[136px] shrink-0 @3xl:mt-1.5 @3xl:h-[47px] @3xl:w-[200px]' />
        <span className='text-[15px] font-extralight [text-shadow:1px_1px_2px_#000] @3xl:mt-6 @3xl:text-[32px] @3xl:leading-8'>
          Public Access to Court Electronic Records
        </span>
      </button>
      <nav className='border-y border-[#dfe1e2] bg-white text-[#112f4e]'>
        <button
          className='flex h-12 w-full items-center gap-2 px-4 text-[18px] @5xl:hidden'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X className='size-5' /> : <MenuIcon className='size-5' />} Menu
        </button>
        {open && (
          <ul className='border-t border-[#dfe1e2] px-4 pb-3 @5xl:hidden'>
            {MENU.flatMap(({ name, to, links }) => links ?? [[name, to ?? '/'] as Link]).map(([name, to]) => (
              <li key={name}>
                <button
                  className='w-full py-2 text-left text-[17px]'
                  onClick={() => {
                    setOpen(false);
                    go(to);
                  }}
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className='mx-[72px] hidden h-[53px] items-center justify-between pr-1 pl-[3px] text-[20px] @5xl:flex'>
          {MENU.map(({ name, to, links }) =>
            links ? (
              <Menu
                key={name}
                items={links.map(([label, target]) => ({ label, onSelect: () => go(target) }))}
                trigger={
                  <button className='flex items-center gap-0.5 hover:underline'>
                    {name}
                    <ChevronDown className='size-[19px] text-[#565c65]' strokeWidth={4} />
                  </button>
                }
              />
            ) : (
              <button key={name} className='hover:underline' onClick={() => go(to ?? '/')}>
                {name}
              </button>
            )
          )}
          <button
            className='flex items-center gap-2 hover:underline'
            onClick={() => setWords(words === null ? '' : null)}
          >
            <Search className='size-[21px]' strokeWidth={3.4} /> Search
            <ChevronDown className='-ml-1.5 size-[19px] text-[#565c65]' strokeWidth={4} />
          </button>
        </div>
        {words !== null && (
          <form
            className='flex justify-end border-t border-[#dfe1e2] bg-[#f0f0f0] px-[72px] py-3'
            onSubmit={(event) => {
              event.preventDefault();
              go(`/search?q=${encodeURIComponent(words)}`);
            }}
          >
            <input
              autoFocus
              aria-label='Search this website'
              className='h-10 w-72 border border-[#565c65] bg-white px-2 text-[17px]'
              value={words}
              onChange={({ target }) => setWords(target.value)}
            />
            <button className='h-10 rounded-r bg-[#005ea2] px-4 text-[16px] font-bold text-white'>
              Search
            </button>
          </form>
        )}
      </nav>
    </header>
  );
}

const Body = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <main className='mx-auto w-full max-w-[1136px] flex-1 px-4 py-8 text-[17px] leading-[1.5] @5xl:px-0'>
    <h1 className='mb-6 text-[32px] leading-tight font-medium text-[#112f4e] @3xl:text-[44px]'>{title}</h1>
    <div className='space-y-4'>{children}</div>
  </main>
);

const TextLink = ({ children, onClick }: { children: ReactNode; onClick: () => void }): React.JSX.Element => (
  <button className='text-left text-[#005ea2] underline' onClick={onClick}>
    {children}
  </button>
);

function Front({ go }: { go: (to: string) => void }): React.JSX.Element {
  const [turned, setTurned] = useState<string>();
  const [faq, setFaq] = useState<string>();
  return (
    <main className='mx-auto w-full max-w-[1136px] flex-1 px-4 @7xl:px-0'>
      <h1 className='pt-8 pb-10 text-[34px] leading-tight font-medium text-[#112f4e] @3xl:text-[48px] @3xl:leading-[60px]'>
        What can we help you accomplish?
      </h1>
      <ul className='grid gap-8 @2xl:grid-cols-2 @5xl:grid-cols-4'>
        {CARDS.map(({ title, text, icon: Icon, links }) => (
          <li
            key={title}
            className='group h-[387px] overflow-hidden border-t-[5px] border-[#d83933] bg-white shadow-[0_4px_8px_rgba(0,0,0,.3)] data-[open=true]:border-[#005ea2] hover:border-[#005ea2]'
            data-open={turned === title}
            onMouseLeave={() => setTurned(undefined)}
          >
            <button
              className='flex h-full w-full flex-col items-center p-[14px] pt-[26px] text-center group-hover:hidden group-data-[open=true]:hidden'
              onClick={() => setTurned(title)}
              onFocus={() => setTurned(title)}
            >
              <Icon className='mb-[25px] h-[70px] w-[88px] shrink-0 text-[#4f97d1]' />
              <span className='block text-[28px] leading-[39px] font-semibold text-[#005ea2]'>{title}</span>
              <span className='mt-2.5 block text-[19.8px] leading-[27.7px]'>{text}</span>
            </button>
            <div className='hidden h-full flex-col bg-[#005ea2] text-white group-hover:flex group-data-[open=true]:flex'>
              <h2 className='px-3 pt-16 pb-6 text-center text-[24px] leading-[33px] font-semibold'>
                {title}
              </h2>
              {links.map(([name, to]) => (
                <button
                  key={name}
                  className='min-h-[53px] border-t border-[#dfe1e2] px-[10px] py-3 text-left text-[19.8px] leading-[27.7px] last:border-b hover:underline'
                  onClick={() => go(to)}
                >
                  {name}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <h2 className='mt-10 border-b-2 border-[#d83933] pb-4 text-[32px] font-semibold text-[#112f4e]'>
        Frequently Asked Questions
      </h2>
      {faqs(useNow(60_000)).map(([question, answer]) => (
        <div key={question} className='border-b border-[#dfe1e2] bg-white'>
          <button
            className='flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[19.8px] leading-[23px] font-bold'
            aria-expanded={faq === question}
            onClick={() => setFaq(faq === question ? undefined : question)}
          >
            {question}
            {faq === question ? <Minus className='size-5 shrink-0' /> : <Plus className='size-5 shrink-0' />}
          </button>
          {faq === question && <p className='px-5 pb-5 text-[17px] leading-[1.5]'>{answer}</p>}
        </div>
      ))}
      <button
        className='mt-3 mb-10 block w-full text-right text-[16px] text-[#005ea2] underline'
        onClick={() => go('/help/faqs')}
      >
        View all questions
      </button>
    </main>
  );
}

function Pricing(): React.JSX.Element {
  const { page, cap, waived } = feesAt(useNow(60_000));
  return (
    <Body title='PACER Pricing: How fees work'>
      <p>
        It costs <b>{usd(page)} per page</b> to access case information. The cost for a single document is
        capped at <b>{usd(cap)}</b>, the equivalent of 30 pages. The cap does not apply to name searches.
      </p>
      <p>
        If you accrue <b>{usd(waived)} or less</b> of charges in a quarter, fees are waived for that period.
      </p>
      {page === 10 && (
        <p>
          Beginning January 1, 2027, the per-page fee will be $0.12, the cap for a single document will be
          $3.60, and the quarterly fee waiver threshold will be $40.00.
        </p>
      )}
      <p>Parties to a case receive one free electronic copy of every document filed in it.</p>
    </Body>
  );
}

function Billing({ go }: { go: (to: string) => void }): React.JSX.Element {
  const account = useAccount('pacer');
  const now = useNow(60_000);
  law.use((s) => s.pacer);
  const [source, setSource] = useState<PaySource | null>(null);
  const [message, setMessage] = useState('');
  if (!account)
    return (
      <Body title='My Account & Billing'>
        <p>
          <TextLink onClick={() => go(LOGIN)}>Log in to your PACER account</TextLink> to see usage and pay a
          bill.
        </p>
      </Body>
    );
  const list = quarters(now);
  return (
    <Body title='My Account & Billing'>
      <p>
        Account <b>{account.username}</b>, {account.displayName}
      </p>
      <div className='overflow-x-auto'>
        <table className='w-full min-w-[480px] border-collapse bg-white text-left text-[16px]'>
          <thead className='bg-[#e7f6f8]'>
            <tr>
              {['Quarter', 'Pages', 'Charges', 'Status'].map((name) => (
                <th key={name} className='border border-[#dfe1e2] px-3 py-2'>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((q) => (
              <tr key={q.name}>
                <td className='border border-[#dfe1e2] px-3 py-2'>{q.name}</td>
                <td className='border border-[#dfe1e2] px-3 py-2'>{q.pages}</td>
                <td className='border border-[#dfe1e2] px-3 py-2'>{usd(q.cents)}</td>
                <td className='border border-[#dfe1e2] px-3 py-2'>
                  {q.owed ? 'Due' : q.waived ? 'Waived' : list[0] === q ? 'Billed after the quarter' : 'Paid'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list
        .filter(({ owed }) => owed)
        .map((q) => (
          <div key={q.name} className='max-w-md space-y-3'>
            <PayWith value={source} onChange={setSource} variant='select' autoSelect label='Pay with' />
            <button
              className='rounded bg-[#005ea2] px-5 py-2.5 font-bold text-white disabled:opacity-50'
              disabled={!source}
              onClick={() => {
                if (!source) return;
                const result = payQuarter(q, source);
                setMessage(result.ok ? `${usd(q.cents)} paid for ${q.name}.` : result.message);
              }}
            >
              Pay {usd(q.cents)} for {q.name}
            </button>
          </div>
        ))}
      {message && <p role='status'>{message}</p>}
    </Body>
  );
}

function Courts({ go }: { go: (to: string) => void }): React.JSX.Element {
  const courts = Object.values(law.use((s) => s.courts)).filter(({ system }) => system === 'ecf');
  return (
    <Body title='Search by Specific Court'>
      <p>
        If you know the federal court where the case was filed, search that court directly. For all courts at
        once use the <TextLink onClick={() => go(PCL)}>PACER Case Locator</TextLink>.
      </p>
      {courts.length ? (
        <ul className='list-disc space-y-1 pl-6'>
          {courts.map(({ host, division, name }) => (
            <li key={host}>
              <TextLink onClick={() => go(`https://${host}/`)}>
                {division} - CM/ECF ({name})
              </TextLink>
            </li>
          ))}
        </ul>
      ) : (
        <p>No district court in this simulated world has a case yet.</p>
      )}
    </Body>
  );
}

const HowToFile = ({ go }: { go: (to: string) => void }): React.JSX.Element => (
  <Body title='How to File a Case'>
    <p>
      Federal courts hear cases about federal law, such as copyright, patents, trademarks and securities, and
      disputes of more than $75,000 between citizens of different states. Everything else is a matter for the
      state courts.
    </p>
    <ol className='list-decimal space-y-2 pl-6'>
      <li>
        <TextLink onClick={() => go(REGISTER)}>Register for a PACER account.</TextLink>
      </li>
      <li>Log in to the CM/ECF system of the court, choose Civil, then Open a Civil Case.</li>
      <li>Describe the claim, pay the filing fee and submit. The court issues the summons.</li>
    </ol>
    <p>
      <TextLink onClick={() => go('https://ecf.cand.uscourts.gov/')}>
        Example: U.S. District Court, Northern District of California
      </TextLink>
    </p>
  </Body>
);

const Policy = (): React.JSX.Element => (
  <Body title='Policy & Procedures'>
    <p>
      Case information is available to anyone with a PACER account. Filers must leave out or redact Social
      Security numbers, names of minor children, financial account numbers and dates of birth.
    </p>
    <p>Accounts with unpaid charges from past quarters can be suspended until they are paid.</p>
  </Body>
);

function Help(): React.JSX.Element {
  return (
    <Body title='Frequently Asked Questions'>
      {faqs(useNow(60_000)).map(([question, answer]) => (
        <section key={question}>
          <h2 className='text-[20px] font-bold'>{question}</h2>
          <p>{answer}</p>
        </section>
      ))}
      <section>
        <h2 className='text-[20px] font-bold'>How do I contact the PACER Service Center?</h2>
        <p>
          Every court answers questions about its own cases: use the address on the last notice you received.
        </p>
      </section>
    </Body>
  );
}

function SiteSearch({ go, words }: { go: (to: string) => void; words: string }): React.JSX.Element {
  const now = useNow(60_000);
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const pages: [string, string, string][] = [
    ...MENU.flatMap(({ name, to, links }) =>
      (links ?? [[name, to ?? '/'] as Link]).map(([n, t]): [string, string, string] => [n, name, t])
    ),
    ...faqs(now).map(([q, a]): [string, string, string] => [q, a, '/help/faqs'])
  ];
  const found = pages.filter(([a, b]) => wanted.every((w) => `${a} ${b}`.toLowerCase().includes(w)));
  return (
    <Body title={`Search results for "${words}"`}>
      {found.map(([name, text, to]) => (
        <p key={name}>
          <TextLink onClick={() => go(to)}>{name}</TextLink>
          <br />
          {text}
        </p>
      ))}
      {!found.length && (
        <p>
          Nothing on this website matches. To look for a case, use the{' '}
          <TextLink onClick={() => go(PCL)}>PACER Case Locator</TextLink>.
        </p>
      )}
    </Body>
  );
}

const Foot = ({ go }: { go: (to: string) => void }): React.JSX.Element => (
  <footer className='shrink-0 bg-[#112f4e] text-white'>
    <div className='mx-auto flex max-w-[1136px] flex-wrap items-center justify-between gap-6 px-4 py-8 text-[18px] @7xl:px-0'>
      <div className='flex flex-wrap gap-6'>
        <button className='hover:underline' onClick={() => go('/help')}>
          About Us
        </button>
        <button className='hover:underline' onClick={() => go('/policy-procedures')}>
          Policy &amp; Procedures
        </button>
        <button className='hover:underline' onClick={() => go('/policy-procedures')}>
          Privacy
        </button>
      </div>
      <div className='text-[15px] leading-6'>
        <p className='text-[20px] font-bold'>PACER Service Center</p>
        <p>
          <SimMark provenance='simulated' verbose />
        </p>
      </div>
    </div>
  </footer>
);
