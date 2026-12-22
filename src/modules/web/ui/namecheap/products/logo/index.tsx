import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Download, Trash2 } from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { SafeSvg } from '@/ui/safe-svg';
import { Spinner } from '@/ui/spinner';
import { saveCompany, useCompany } from '@/world/company';
import { Button, Field, focus, Input, Notice, Select } from '../../kit';
import {
  change,
  download,
  easel,
  edit,
  familyOf,
  FONTS,
  loadFont,
  maker,
  paint,
  propose,
  squareFile,
  startProject
} from './engine';
import type { Layout, LogoProject } from './engine';

const LAYOUTS: [Layout, string][] = [
  ['side', 'Symbol on the left'],
  ['above', 'Symbol on top'],
  ['symbol', 'Symbol only']
];

function Start({ onStart }: { onStart: () => void }): React.JSX.Element {
  const company = useCompany();
  const [name, setName] = useState(company?.name ?? '');
  const [tagline, setTagline] = useState('');
  const [what, setWhat] = useState(company?.description ?? '');
  return (
    <form
      className='mx-auto grid max-w-xl gap-5 px-4 py-8'
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void propose(startProject(name.trim(), tagline.trim(), what.trim()));
        onStart();
      }}
    >
      <div className='text-center'>
        <h1 className='text-3xl font-light text-(--strong)'>Logo Maker</h1>
        <p className='mt-2 text-(--muted)'>Free. You own what you make here.</p>
      </div>
      <Field label='Name on the logo'>
        {(id) => <Input id={id} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label='Tagline'>
        {(id) => (
          <Input
            id={id}
            value={tagline}
            maxLength={60}
            placeholder='Can stay empty'
            onChange={(e) => setTagline(e.target.value)}
          />
        )}
      </Field>
      <Field label='What does it do?'>
        {(id) => (
          <textarea
            id={id}
            rows={3}
            maxLength={400}
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            className={cn(focus, 'w-full rounded-[3px] border border-[#c9c9c9] bg-white p-3 text-base')}
          />
        )}
      </Field>
      <Button type='submit' look='orange' className='h-12 w-full text-sm' disabled={!name.trim()}>
        Show me logos
      </Button>
    </form>
  );
}

function Preview({ project }: { project: LogoProject }): React.JSX.Element {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    void paint(project, 520).then(
      (canvas) => {
        if (!current) return;
        canvas.className = 'h-auto max-h-80 w-auto max-w-full';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Logo of ${project.name}`);
        holder.current?.replaceChildren(canvas);
      },
      () => undefined
    );
    return () => void (current = false);
  }, [project]);
  return (
    <div
      ref={holder}
      className='grid min-h-52 place-items-center overflow-hidden rounded-lg border border-(--line)'
      style={{ background: project.ground }}
    />
  );
}

function Studio({ project }: { project: LogoProject }): React.JSX.Element {
  const { busy, trouble } = easel.use((s) => s);
  const company = useCompany();
  const [wish, setWish] = useState('');
  const symbol = project.symbols.find(({ id }) => id === project.picked);
  const set = (recipe: (p: LogoProject) => void): void => edit(project.id, recipe);
  useEffect(() => Object.keys(FONTS).forEach((id) => void loadFont(id)), []);
  return (
    <div className='mx-auto grid max-w-6xl gap-6 px-4 py-6 @3xl:grid-cols-[minmax(0,1fr)_360px]'>
      <div className='min-w-0'>
        <div className='mb-4 flex items-center gap-3'>
          <h1 className='min-w-0 flex-1 truncate text-2xl font-light text-(--strong)'>{project.name}</h1>
          <Button onClick={() => maker.set((s) => void (s.current = null))}>All logos</Button>
        </div>
        {symbol ? (
          <Preview project={project} />
        ) : (
          <div className='grid min-h-52 place-items-center rounded-lg border border-(--line) text-(--muted)'>
            {busy ? (
              <span className='flex items-center gap-3'>
                <Spinner size={20} /> Drawing four ideas
              </span>
            ) : (
              'Nothing drawn yet.'
            )}
          </div>
        )}
        {symbol?.idea && <p className='mt-2 text-sm text-(--muted)'>{symbol.idea}</p>}
        {trouble && (
          <div className='mt-3'>
            <Notice kind='error'>{trouble}</Notice>
          </div>
        )}
        <ul className='mt-4 grid grid-cols-4 gap-2 @xl:grid-cols-6'>
          {project.symbols.map((s) => (
            <li key={s.id}>
              <button
                type='button'
                aria-label={s.idea || 'Symbol'}
                aria-pressed={s.id === project.picked}
                onClick={() => set((p) => void (p.picked = s.id))}
                className={cn(
                  focus,
                  'grid aspect-square w-full place-items-center rounded-lg border-2 bg-white p-2',
                  s.id === project.picked ? 'border-(--orange)' : 'border-(--line)'
                )}
              >
                <SafeSvg svg={s.svg} alt='' className='size-full object-contain' />
              </button>
            </li>
          ))}
          {busy && project.symbols.length > 0 && (
            <li className='grid aspect-square place-items-center rounded-lg border-2 border-dashed border-(--line)'>
              <Spinner size={20} />
            </li>
          )}
        </ul>
        <div className='mt-3 flex flex-wrap gap-2'>
          <Button disabled={busy} onClick={() => void propose(project.id)}>
            Four more ideas
          </Button>
        </div>
      </div>
      <div className='grid content-start gap-5'>
        {symbol && (
          <form
            className='grid gap-2'
            onSubmit={(e) => {
              e.preventDefault();
              if (wish.trim() && !busy) void change(project.id, wish.trim()).then((ok) => ok && setWish(''));
            }}
          >
            <Field label='Change the symbol'>
              {(id) => (
                <Input
                  id={id}
                  value={wish}
                  placeholder='Rounder, and dark blue instead of red'
                  onChange={(e) => setWish(e.target.value)}
                />
              )}
            </Field>
            <Button type='submit' busy={busy} disabled={!wish.trim()} className='h-10'>
              Change it
            </Button>
          </form>
        )}
        <Field label='Name on the logo'>
          {(id) => (
            <Input
              id={id}
              value={project.name}
              maxLength={40}
              onChange={(e) => set((p) => void (p.name = e.target.value))}
            />
          )}
        </Field>
        <Field label='Tagline'>
          {(id) => (
            <Input
              id={id}
              value={project.tagline}
              maxLength={60}
              onChange={(e) => set((p) => void (p.tagline = e.target.value))}
            />
          )}
        </Field>
        <Field label='Typeface'>
          {(id) => (
            <Select
              id={id}
              className='w-full'
              style={{ fontFamily: familyOf(project.font) }}
              value={project.font}
              onChange={(e) => set((p) => void (p.font = e.target.value))}
            >
              {Object.entries(FONTS).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label='Layout'>
          {(id) => (
            <Select
              id={id}
              className='w-full'
              value={project.layout}
              onChange={(e) => set((p) => void (p.layout = e.target.value as Layout))}
            >
              {LAYOUTS.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className='flex gap-6'>
          {(['ink', 'ground'] as const).map((key) => (
            <label key={key} className='flex items-center gap-2.5 text-sm font-bold text-(--muted)'>
              <input
                type='color'
                value={project[key]}
                onChange={(e) => set((p) => void (p[key] = e.target.value))}
                className={cn(focus, 'h-10 w-12 rounded border border-(--line) bg-white p-1')}
              />
              {key === 'ink' ? 'Letters' : 'Background'}
            </label>
          ))}
        </div>
        {symbol && (
          <div className='grid gap-2 border-t border-(--line) pt-5'>
            <Button
              look='orange'
              className='h-12 text-sm'
              onClick={() =>
                void download(project).then(
                  () => toast('Three files are in Downloads'),
                  () => toast('There is no room to save the logo.')
                )
              }
            >
              <Download size={17} /> Download
            </Button>
            {company && (
              <Button
                className='h-11'
                onClick={() =>
                  void squareFile(project).then((logoUrl) => {
                    saveCompany({ ...company, logoUrl });
                    toast(`This is the logo of ${company.name} now`, {
                      label: 'Look',
                      run: () => openApp('company')
                    });
                  })
                }
              >
                Use it for {company.name}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function LogoMaker(): React.JSX.Element {
  const { projects, current } = maker.use((s) => s);
  const [fresh, setFresh] = useState(false);
  const project = current ? projects[current] : undefined;
  const list = Object.values(projects).sort((a, b) => b.changedAt - a.changedAt);
  if (project) return <Studio project={project} />;
  if (fresh || !list.length) return <Start onStart={() => setFresh(false)} />;
  return (
    <div className='mx-auto max-w-4xl px-4 py-8'>
      <div className='flex items-center gap-4'>
        <h1 className='flex-1 text-3xl font-light text-(--strong)'>Your logos</h1>
        <Button look='orange' onClick={() => setFresh(true)}>
          New logo
        </Button>
      </div>
      <ul className='mt-6 grid grid-cols-2 gap-4 @3xl:grid-cols-4'>
        {list.map((p) => {
          const symbol = p.symbols.find(({ id }) => id === p.picked);
          return (
            <li key={p.id} className='relative rounded-lg border border-(--line) bg-white'>
              <button
                type='button'
                className={cn(focus, 'grid w-full justify-items-center gap-3 rounded-lg p-5')}
                onClick={() => maker.set((s) => void (s.current = p.id))}
              >
                {symbol ? (
                  <SafeSvg svg={symbol.svg} alt='' className='size-20 object-contain' />
                ) : (
                  <span className='size-20 rounded bg-(--hair)' />
                )}
                <span className='w-full truncate text-center font-bold text-(--strong)'>{p.name}</span>
              </button>
              <button
                type='button'
                aria-label={`Delete the logo ${p.name}`}
                className={cn(focus, 'absolute top-1 right-1 rounded p-2 text-(--faint)')}
                onClick={() => maker.set((s) => void delete s.projects[p.id])}
              >
                <Trash2 size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
