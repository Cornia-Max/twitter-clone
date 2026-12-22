import { useEffect, useState } from 'react';
import {
  BookOpen,
  Code,
  Copy,
  FileText,
  Folder,
  GitBranch,
  GitPullRequest,
  LineChart,
  Lock
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { copyText } from '@/ui/code-block';
import { toast } from '@/os/api';
import { bytes, RelativeTime } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { publicNotice } from '../../engine/papers';
import { publicFiles, type PublicFile } from '../../engine/record';
import { useCases } from '../../engine/state';
import { Go } from '../link';
import { plain } from '../route';
import { BUTTON, Frame, LINE, LINK, MUTED, SUNKEN } from './frame';
import type { SurfaceProps } from '@/contracts/module';
import type { ReactNode } from 'react';

const REPO = '/github/dmca';
const RAW = 'https://raw.githubusercontent.com/github/dmca/master/README.md';

interface Row {
  name: string;
  to: string;
  dir: boolean;
  /** Newest of this world's notices in it. */
  latest?: PublicFile;
}

const rowsOf = (files: PublicFile[], folder: string, now: number): Row[] => {
  const parts = folder.split('/').filter(Boolean);
  const today = new Date(now);
  const inside = (name: string): PublicFile | undefined =>
    files.find(({ path }) => path.startsWith(`${folder}/${name}/`));
  const names =
    parts.length === 0
      ? Array.from({ length: today.getUTCFullYear() - 2010 }, (_, i) => String(2011 + i))
      : parts.length === 1
        ? Array.from(
            { length: Number(parts[0]) === today.getUTCFullYear() ? today.getUTCMonth() + 1 : 12 },
            (_, i) => String(i + 1).padStart(2, '0')
          )
        : [];
  if (names.length)
    return names.map((name) => ({
      name,
      dir: true,
      to: `${REPO}/tree/master${folder}/${name}`,
      latest: inside(name)
    }));
  return files
    .filter(({ path }) => path.startsWith(`${folder}/`))
    .map((file) => ({
      name: file.path.split('/').pop()!,
      dir: false,
      to: `${REPO}/blob/master${file.path}`,
      latest: file
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

function Table({
  rows,
  up,
  navigate,
  readme
}: {
  rows: Row[];
  up?: string;
  navigate: SurfaceProps['navigate'];
  readme?: boolean;
}): React.JSX.Element {
  const newest = rows.flatMap(({ latest }) => latest ?? []).sort((a, b) => b.at - a.at)[0] as
    PublicFile | undefined;
  const cell = `flex h-[41px] items-center gap-3 border-t px-4 hover:bg-[#f6f8fa] dark:hover:bg-[#151b23] ${LINE}`;
  return (
    <div className={`overflow-hidden rounded-md border ${LINE}`}>
      <div className={`flex min-h-[54px] items-center gap-2 px-4 ${SUNKEN}`}>
        <span className='font-semibold'>GitHub</span>
        <span className={`truncate ${MUTED}`}>Process DMCA request</span>
        {newest && (
          <span className={`ml-auto shrink-0 ${MUTED}`}>
            <RelativeTime at={newest.at} />
          </span>
        )}
      </div>
      {up !== undefined && (
        <Go to={up} navigate={navigate} className={cell}>
          <Folder className='size-4 fill-[#54aeff] text-[#54aeff] dark:fill-[#9198a1] dark:text-[#9198a1]' />
          ..
        </Go>
      )}
      {rows.map(({ name, to, dir, latest }) => (
        <Go key={name} to={to} navigate={navigate} className={cell}>
          {dir ? (
            <Folder className='size-4 shrink-0 fill-[#54aeff] text-[#54aeff] dark:fill-[#9198a1] dark:text-[#9198a1]' />
          ) : (
            <FileText className={`size-4 shrink-0 ${MUTED}`} />
          )}
          <span className='min-w-0 truncate hover:underline'>{name}</span>
          {latest && !dir && <SimMark provenance='simulated' />}
          <span className={`ml-auto hidden w-[41%] truncate @3xl:block ${MUTED}`}>
            {latest ? 'Process DMCA request' : ''}
          </span>
          <span
            className={`w-28 shrink-0 text-right ${MUTED} ${latest ? '' : 'hidden @3xl:block'} max-@3xl:ml-auto`}
          >
            {latest && <RelativeTime at={latest.at} />}
          </span>
        </Go>
      ))}
      {readme && (
        <a href='#readme' className={cell}>
          <FileText className={`size-4 ${MUTED}`} />
          README.md
        </a>
      )}
    </div>
  );
}

function Readme(): React.JSX.Element {
  const [text, setText] = useState<string | null>();
  useEffect(() => {
    let gone = false;
    mirror
      .raw(RAW)
      .then((file) => !gone && setText(file?.status === 200 ? file.body : null))
      .catch(() => !gone && setText(null));
    return () => void (gone = true);
  }, []);
  return (
    <section id='readme' className={`mt-4 rounded-md border ${LINE}`}>
      <h2 className={`flex h-12 items-center gap-2 border-b px-4 font-semibold ${LINE}`}>
        <BookOpen className={`size-4 ${MUTED}`} /> README
      </h2>
      <div className='p-4 @3xl:p-8'>
        {text === undefined ? (
          <p className={MUTED}>Loading…</p>
        ) : text === null ? (
          <p className={MUTED}>
            The README could not be loaded. Check your connection and open the page again.
          </p>
        ) : (
          <Markdown text={text} />
        )}
      </div>
    </section>
  );
}

function FileView({ file }: { file: PublicFile }): React.JSX.Element {
  const text = publicNotice(file.item, file.which);
  const lines = text.split('\n');
  return (
    <div className={`overflow-hidden rounded-md border ${LINE}`}>
      <div className={`flex min-h-12 flex-wrap items-center gap-3 border-b px-3 py-2 ${LINE} ${SUNKEN}`}>
        <span className={`rounded-md border bg-white px-3 py-[3px] font-semibold dark:bg-[#0d1117] ${LINE}`}>
          Preview
        </span>
        <span className={`font-mono text-xs ${MUTED}`}>
          {lines.length} lines ({lines.filter((line) => line.trim()).length} loc) ·{' '}
          {bytes(new Blob([text]).size, { binary: true }).replace('iB', 'B')}
        </span>
        <SimMark provenance='simulated' />
        <button
          type='button'
          aria-label='Copy raw file'
          title='Copy raw file'
          className={`ml-auto ${BUTTON}`}
          onClick={() => {
            void copyText(text);
            toast('Copied!');
          }}
        >
          <Copy className='size-4' />
        </button>
      </div>
      <div className='p-4 @3xl:px-12 @3xl:py-8'>
        <Markdown text={text} />
      </div>
    </div>
  );
}

const TABS: [string, string, typeof Code][] = [
  ['Code', '', Code],
  ['Pull requests', '/pulls', GitPullRequest],
  ['Security', '/security', Lock],
  ['Insights', '/pulse', LineChart]
];

/** github.com/github/dmca: the real repository, with the notices of this world where they would have been published. */
export default function Notices({ path, navigate }: SurfaceProps): React.JSX.Element {
  const cases = useCases();
  const now = useNow(60_000);
  const files = publicFiles(cases);
  const inside = plain(path).replace(/^\/github\/dmca(?:\/(?:tree|blob)\/(?:master|HEAD)(?=\/|$))?/, '');
  const file = files.find((entry) => entry.path === inside);
  const parts = inside.split('/').filter(Boolean);
  const parent = `/${parts.slice(0, -1).join('/')}`.replace(/\/$/, '');
  const trail: ReactNode = (
    <nav aria-label='Path' className='text-base'>
      <Go to={REPO} navigate={navigate} className={`font-semibold ${LINK}`}>
        dmca
      </Go>
      {parts.map((part, index) => (
        <span key={part}>
          <span className={`px-1 ${MUTED}`}>/</span>
          {index === parts.length - 1 ? (
            <strong className='font-semibold break-all'>{part}</strong>
          ) : (
            <Go
              to={`${REPO}/tree/master/${parts.slice(0, index + 1).join('/')}`}
              navigate={navigate}
              className={LINK}
            >
              {part}
            </Go>
          )}
        </span>
      ))}
    </nav>
  );
  return (
    <Frame
      navigate={navigate}
      crumb={
        <>
          <Go to='/github' navigate={navigate} className='hover:underline'>
            github
          </Go>
          <span className={`px-1.5 ${MUTED}`}>/</span>
          <Go to={REPO} navigate={navigate} className='font-semibold hover:underline'>
            dmca
          </Go>
        </>
      }
      below={
        <nav className='flex h-12 items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none]'>
          {TABS.map(([label, to, Icon], index) => (
            <Go
              key={label}
              to={REPO + to}
              navigate={navigate}
              className={`relative flex h-8 shrink-0 items-center gap-2 rounded-md px-2 hover:bg-[#818b981a] ${index ? '' : 'font-semibold after:absolute after:inset-x-0 after:-bottom-2 after:h-0.5 after:bg-[#fd8c73]'}`}
            >
              <Icon className={`size-4 ${MUTED}`} />
              {label}
            </Go>
          ))}
        </nav>
      }
    >
      <main className='mx-auto w-full max-w-[1280px] px-4 pt-6 pb-16 @3xl:px-8'>
        {inside ? (
          <>
            <div className='mb-4 flex flex-wrap items-center gap-3'>
              <span className={BUTTON}>
                <GitBranch className={`size-4 ${MUTED}`} /> master
              </span>
              {trail}
            </div>
            {file ? (
              <FileView file={file} />
            ) : (
              <Table
                rows={rowsOf(files, inside, now)}
                up={parent ? `${REPO}/tree/master${parent}` : REPO}
                navigate={navigate}
              />
            )}
          </>
        ) : (
          <>
            <div className={`mb-4 flex items-center gap-2 border-b pb-4 ${LINE}`}>
              <h1 className='text-xl font-semibold'>dmca</h1>
              <span
                className={`rounded-full border px-2 text-xs leading-[18px] font-medium ${LINE} ${MUTED}`}
              >
                Public
              </span>
            </div>
            <div className='grid gap-6 @5xl:grid-cols-[minmax(0,1fr)_296px]'>
              <div className='min-w-0'>
                <span className={`mb-4 ${BUTTON}`}>
                  <GitBranch className={`size-4 ${MUTED}`} /> master
                </span>
                <Table rows={rowsOf(files, '', now)} navigate={navigate} readme />
                <Readme />
              </div>
              <aside className='order-first @5xl:order-none'>
                <h2 className='text-base font-semibold'>About</h2>
                <p className='my-4'>
                  Repository with text of DMCA takedown notices as received. GitHub does not endorse or adopt
                  any assertion contained in the following notices. Users identified in the notices are
                  presumed innocent until proven guilty. Additional information about our DMCA policy can be
                  found at
                </p>
                <Go
                  to='https://docs.github.com/en/site-policy/content-removal-policies/dmca-takedown-policy'
                  className={`font-semibold break-words ${LINK}`}
                >
                  docs.github.com/…/dmca-takedown-policy
                </Go>
              </aside>
            </div>
          </>
        )}
      </main>
    </Frame>
  );
}
