import { useState } from 'react';
import cn from 'clsx';
import { pickFile } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media';
import { proposeNote, updateProfile, usePost, useMe, useXAccount, XError } from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { ACCENT_HEX, ACCENTS, BACKGROUNDS, display, useBackground } from '../core/theme';
import { AvatarImage, NameBadges } from '../parts/avatar';
import { XButton } from '../parts/button';
import { DialogHeader, XDialog } from '../parts/dialog';
import { Field } from '../parts/field';
import { Loading } from '../parts/page';
import { PostText } from '../parts/post-text';
import type { Id } from '@/contracts/common';
import type { XAccount } from '../../engine';
import type { Background } from '../core/theme';

const SWATCH: Record<Background, [label: string, background: string, text: string]> = {
  default: ['Default', '#ffffff', '#0f1419'],
  dim: ['Dim', '#15202b', '#f7f9f9'],
  dark: ['Lights out', '#000000', '#f7f9f9']
};

/** "Customize your view": colour and background. */
export function DisplayDialog(): React.JSX.Element {
  const { close } = useNav();
  const me = useMe();
  const accent = display.use((s) => s.accent);
  const automatic = display.use((s) => s.background === 'auto');
  const background = useBackground();
  return (
    <XDialog open onClose={close} label='Customize your view' className='overflow-y-auto px-8 py-8'>
      <h2 className='mt-3 text-center text-[23px] leading-7 font-extrabold'>Customize your view</h2>
      <p className='mt-2 text-center text-(--x-dim)'>
        These settings affect X in this phone and in its browser.
      </p>
      {me && (
        <div className='mx-auto mt-5 flex max-w-[460px] gap-2 rounded-2xl border border-(--x-line) px-4 py-3'>
          <AvatarImage account={me} />
          <div className='min-w-0'>
            <p className='flex items-center gap-1'>
              <b className='truncate'>{me.name}</b>
              <NameBadges account={me} />
              <span className='truncate text-(--x-dim)'>@{me.handle}</span>
            </p>
            <p>
              <PostText text='At the heart of X are short messages called posts — just like this one — which can include photos, videos, links, text, hashtags, and mentions like @X.' />
            </p>
          </div>
        </div>
      )}
      <h3 className='mt-6 mb-1 text-[13px] font-bold text-(--x-dim)'>Color</h3>
      <div
        role='radiogroup'
        aria-label='Color'
        className='flex justify-around rounded-2xl bg-(--x-card) py-3'
      >
        {ACCENTS.map((id) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={id === accent}
            aria-label={id}
            className='grid size-10 place-items-center rounded-full text-white transition-transform hover:scale-110'
            style={{ background: ACCENT_HEX[id] }}
            onClick={() => display.set((s) => void (s.accent = id))}
          >
            {id === accent && <Icon name='check' size={20} />}
          </button>
        ))}
      </div>
      <h3 className='mt-6 mb-1 text-[13px] font-bold text-(--x-dim)'>Background</h3>
      <div role='radiogroup' aria-label='Background' className='flex gap-2 rounded-2xl bg-(--x-card) p-3'>
        {BACKGROUNDS.map((id) => {
          const [label, color, text] = SWATCH[id];
          const on = !automatic && id === background;
          return (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={on}
              className={cn(
                'flex h-16 min-w-0 flex-1 items-center justify-center gap-2 rounded-[4px] border font-bold',
                on ? 'border-2 border-(--x-accent)' : 'border-(--x-line-strong)'
              )}
              style={{ background: color, color: text }}
              onClick={() =>
                display.set((s) => {
                  s.background = id;
                  if (id !== 'default') s.darkStyle = id;
                })
              }
            >
              <span
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-full border-2',
                  on ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)' : 'border-[#71767b]'
                )}
              >
                {on && <Icon name='check' size={12} />}
              </span>
              <span className='truncate'>{label}</span>
            </button>
          );
        })}
      </div>
      <label className='mt-3 flex cursor-pointer items-center justify-between rounded-2xl bg-(--x-card) px-4 py-3'>
        <span>
          <b className='block'>Follow the phone</b>
          <span className='text-(--x-dim)'>Light by day, dark when the phone is in dark mode.</span>
        </span>
        <input
          type='checkbox'
          checked={automatic}
          className='size-5 accent-(--x-accent)'
          onChange={(event) =>
            display.set((s) => void (s.background = event.target.checked ? 'auto' : background))
          }
        />
      </label>
      <div className='mt-6 text-center'>
        <XButton look='accent' onClick={close}>
          Done
        </XButton>
      </div>
    </XDialog>
  );
}

const SHORTCUTS: [string, [string, string[]][]][] = [
  [
    'Navigation',
    [
      ['Shortcut help', ['?']],
      ['Next post', ['j']],
      ['Previous post', ['k']],
      ['Load new posts', ['.']],
      ['Home', ['g', 'h']],
      ['Explore', ['g', 'e']],
      ['Notifications', ['g', 'n']],
      ['Profile', ['g', 'p']],
      ['Messages', ['g', 'm']]
    ]
  ],
  [
    'Actions',
    [
      ['New post', ['n']],
      ['Like', ['l']],
      ['Reply', ['r']],
      ['Repost', ['t']],
      ['Bookmark', ['b']],
      ['Share post', ['s']],
      ['Search', ['/']],
      ['Open post details', ['Enter']]
    ]
  ]
];

export function ShortcutsDialog(): React.JSX.Element {
  const { close } = useNav();
  return (
    <XDialog
      open
      onClose={close}
      label='Keyboard shortcuts'
      className='flex max-h-[90cqh] flex-col overflow-y-auto'
    >
      <DialogHeader title='Keyboard shortcuts' onClose={close} />
      <div className='grid gap-x-10 px-6 pb-6 @lg:grid-cols-2'>
        {SHORTCUTS.map(([title, rows]) => (
          <section key={title}>
            <h3 className='py-3 text-xl font-extrabold'>{title}</h3>
            <dl>
              {rows.map(([label, keys]) => (
                <div key={label} className='flex items-center justify-between py-1.5'>
                  <dt>{label}</dt>
                  <dd className='flex gap-1'>
                    {keys.map((key) => (
                      <kbd
                        key={key}
                        className='min-w-7 rounded-[4px] border border-(--x-line-strong) px-1.5 text-center font-chirp'
                      >
                        {key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </XDialog>
  );
}

function PictureButton({
  label,
  onPick,
  children,
  className
}: {
  label: string;
  onPick: (url: string) => void;
  children?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('absolute inset-0 flex items-center justify-center gap-4', className)}>
      <button
        type='button'
        aria-label={label}
        title={label}
        className='grid size-11 place-items-center rounded-full bg-[rgb(15_20_25/0.6)] text-white transition-colors hover:bg-[rgb(39_44_48/0.6)]'
        onClick={() =>
          void pickFile({ accept: 'image/*', title: label }).then((file) => file && onPick(file.url))
        }
      >
        <Icon name='image' size={22} />
      </button>
      {children}
    </div>
  );
}

function EditForm({ me }: { me: XAccount }): React.JSX.Element {
  const { close } = useNav();
  const { toast, confirm } = useActions();
  const [form, setForm] = useState({
    name: me.name,
    bio: me.bio,
    location: me.location ?? '',
    website: me.website ?? '',
    avatarUrl: me.avatarUrl,
    bannerUrl: me.bannerUrl ?? ''
  });
  const banner = useMediaUrl(form.bannerUrl);
  const set = (patch: Partial<typeof form>): void => setForm({ ...form, ...patch });
  const changed = (Object.keys(form) as (keyof typeof form)[]).some((key) => form[key] !== (me[key] ?? ''));
  const badUrl = !!form.website && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(form.website.trim());
  const leave = (): void => {
    if (!changed) return close();
    confirm({
      title: 'Discard changes?',
      text: 'This can’t be undone and you’ll lose your changes.',
      confirm: 'Discard',
      danger: true,
      run: close
    });
  };
  return (
    <XDialog
      open
      onClose={leave}
      label='Edit profile'
      className='flex max-h-[90cqh] flex-col overflow-y-auto'
    >
      <DialogHeader title='Edit profile' onClose={leave}>
        <XButton
          size='sm'
          disabled={!form.name.trim() || badUrl}
          onClick={() => {
            const website = form.website.trim();
            updateProfile({
              ...form,
              name: form.name.trim(),
              bio: form.bio.trim(),
              location: form.location.trim() || undefined,
              website: website ? (/^https?:/i.test(website) ? website : `https://${website}`) : undefined,
              bannerUrl: form.bannerUrl || undefined
            });
            if (changed) toast('Your profile was updated.');
            close();
          }}
        >
          Save
        </XButton>
      </DialogHeader>
      <div className='pb-16'>
        <div className='relative aspect-[3/1] bg-(--x-line-strong)/60'>
          {banner && <img src={banner} alt='' className='size-full object-cover' />}
          <PictureButton
            label='Add banner photo'
            onPick={(bannerUrl) => set({ bannerUrl })}
            className='bg-black/20'
          >
            {form.bannerUrl && (
              <button
                type='button'
                aria-label='Remove photo'
                title='Remove photo'
                className='grid size-11 place-items-center rounded-full bg-[rgb(15_20_25/0.6)] text-white hover:bg-[rgb(39_44_48/0.6)]'
                onClick={() => set({ bannerUrl: '' })}
              >
                <Icon name='close' size={22} />
              </button>
            )}
          </PictureButton>
        </div>
        <div className='relative -mt-12 ml-4 w-fit overflow-hidden rounded-full border-4 border-(--x-bg) bg-(--x-bg)'>
          <AvatarImage account={{ avatarUrl: form.avatarUrl, verified: me.verified }} size={112} />
          <PictureButton
            label='Add avatar photo'
            onPick={(avatarUrl) => set({ avatarUrl })}
            className='bg-black/30'
          />
        </div>
        <div className='flex flex-col gap-6 px-4 pt-4'>
          <Field
            label='Name'
            value={form.name}
            onText={(name) => set({ name })}
            counter={50}
            error={form.name.trim() ? undefined : 'Name can’t be blank'}
          />
          <Field label='Bio' value={form.bio} onText={(bio) => set({ bio })} counter={160} rows={3} />
          <Field
            label='Location'
            value={form.location}
            onText={(location) => set({ location })}
            counter={30}
          />
          <Field
            label='Website'
            value={form.website}
            onText={(website) => set({ website })}
            counter={100}
            error={badUrl ? 'Url is not valid' : undefined}
          />
        </div>
      </div>
    </XDialog>
  );
}

export function EditProfileDialog(): React.JSX.Element | null {
  const me = useMe();
  return me ? <EditForm key={me.id} me={me} /> : null;
}

const MIN_NOTE = 20;

/** Proposes context for a post of this world; other contributors decide whether it is shown. */
export function NoteDialog({ id }: { id: Id }): React.JSX.Element {
  const { close } = useNav();
  const { attempt, toast } = useActions();
  const post = usePost(id);
  const author = useXAccount(post?.authorId);
  const [text, setText] = useState('');
  return (
    <XDialog
      open
      onClose={close}
      label='Write a note'
      className='flex max-h-[90cqh] flex-col overflow-y-auto'
    >
      <DialogHeader title='Write a note' onClose={close}>
        <XButton
          size='sm'
          disabled={text.trim().length < MIN_NOTE}
          onClick={() => {
            const sent = attempt(() => {
              const result = proposeNote(id, text.trim());
              if (!result.ok) throw new XError(result.message);
            });
            if (!sent) return;
            toast('Your note was submitted. Other contributors rate it before it is shown.');
            close();
          }}
        >
          Submit
        </XButton>
      </DialogHeader>
      <div className='flex flex-col gap-4 px-4 pb-6'>
        {post && author ? (
          <blockquote className='rounded-2xl border border-(--x-line) p-3'>
            <footer className='text-(--x-dim)'>
              <b className='text-(--x-text)'>{author.name}</b> @{author.handle}
            </footer>
            <p className='mt-1 line-clamp-6 whitespace-pre-wrap'>{post.text}</p>
          </blockquote>
        ) : (
          <Loading />
        )}
        <Field
          label='What do people need to know?'
          rows={5}
          counter={280}
          value={text}
          onText={setText}
          hint='Explain why the post is misleading and link to a source that shows it. Notes with a source are shown more often.'
        />
      </div>
    </XDialog>
  );
}
