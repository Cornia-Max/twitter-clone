import { useState } from 'react';
import cn from 'clsx';
import { brainAvailable, BrainError } from '@/brain';
import { openApp, share, toast } from '@/os/api';
import { useMediaUrl, vfsUrl } from '@/ui/media-url';
import { finished, KINDS, notInProof, saveProof, writeProof } from '@/world/story';
import { Area, Busy, Button, Field, Pick, QUIET, RED, RULE, TextLink } from './parts';
import type { Proof, ProofKind, Story } from '@/world/story';

const KIND_LIST = (Object.keys(KINDS) as ProofKind[]).map((id) => [id, KINDS[id].label] as const);

/** What is copied out of the page takes its marks along, also when somebody has deleted them in the field. */
const copyMarked =
  (kind: ProofKind, story: Story) =>
  (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (selectionStart === selectionEnd) return;
    // Whole lines: half a line would leave its mark behind.
    const from = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const end = value.indexOf('\n', selectionEnd);
    event.preventDefault();
    event.clipboardData.setData(
      'text/plain',
      finished(kind, value.slice(from, end < 0 ? undefined : end), story)
    );
  };

function Picture({ url, alt }: { url: string; alt: string }): React.JSX.Element {
  const src = useMediaUrl(url);
  return src ? (
    <img src={src} alt={alt} className={cn('w-full rounded-lg border', RULE)} />
  ) : (
    <div className={cn('h-40 rounded-lg border', RULE)} />
  );
}

/** Claude writes it, or the player does, and then every word can be changed. */
export function ProofPage({
  story,
  proof,
  onSaved
}: {
  story: Story;
  proof?: Proof;
  onSaved: (proof: Proof) => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<ProofKind>(proof?.kind ?? 'log');
  const [shows, setShows] = useState('');
  const [name, setName] = useState(proof?.name.replace(/\.\w+$/, '') ?? '');
  const [text, setText] = useState(proof?.text ?? '');
  const [open, setOpen] = useState(!!proof);
  const [busy, setBusy] = useState<'' | 'writing' | 'saving'>('');
  const [trouble, setTrouble] = useState('');
  const dirty = !proof || text !== proof.text;

  const ask = async (): Promise<void> => {
    if (busy) return;
    setTrouble('');
    if (!brainAvailable('live'))
      return setTrouble('Claude is not available right now. You can write it yourself.');
    setBusy('writing');
    try {
      const made = await writeProof(story.id, kind, shows);
      if (!made.ok) return setTrouble(made.why);
      setName(made.name);
      setText(made.text);
      setOpen(true);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      setTrouble(
        error.problem === 'refused'
          ? 'Claude does not want to write this. Ask for something else, or write it yourself.'
          : 'That did not work. Try again in a moment, or write it yourself.'
      );
    } finally {
      setBusy('');
    }
  };
  const save = async (): Promise<Proof | undefined> => {
    if (busy) return undefined;
    const no = notInProof(`${name}\n${text}`);
    setTrouble(no ?? '');
    if (no) return undefined;
    setBusy('saving');
    try {
      const saved = await saveProof(story.id, { id: proof?.id, kind, name: name || story.title, text });
      setText(saved.text ?? text);
      onSaved(saved);
      return saved;
    } catch (error) {
      console.error('[story] proof', error);
      setTrouble('It could not be saved. Is there room left on the phone?');
      return undefined;
    } finally {
      setBusy('');
    }
  };

  if (!open)
    return (
      <div>
        <h1 className='text-[26px] leading-tight font-semibold'>New proof</h1>
        <Field label='What kind'>
          <Pick
            label='What kind'
            value={kind}
            options={KIND_LIST}
            onChange={(value) => value && setKind(value)}
          />
        </Field>
        <Field label='What it shows'>
          <Area
            aria-label='What it shows'
            value={shows}
            maxLength={800}
            placeholder='That somebody switched off the record of who used it, on a night in October.'
            onChange={(event) => setShows(event.target.value)}
            className={cn('min-h-20 border-b py-1 font-serif text-[18px] leading-7', RULE)}
          />
        </Field>
        {trouble && (
          <p role='alert' className={cn('mt-4 text-[15px]', RED)}>
            {trouble}
          </p>
        )}
        <div className='mt-6 flex flex-wrap gap-2'>
          {busy ? (
            <Busy>Writing it</Busy>
          ) : (
            <>
              <Button kind='ink' onClick={() => void ask()}>
                Write it for me
              </Button>
              <Button onClick={() => setOpen(true)}>Write it myself</Button>
            </>
          )}
        </div>
      </div>
    );

  const mono = kind === 'log' || kind === 'table';
  return (
    <div>
      <h1 className='text-[22px] leading-tight font-semibold break-words'>
        {proof?.name ?? `${name || 'Untitled'}.${KINDS[kind].ending}`}
      </h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>
        Change any word. The marks come back by themselves: outside of this game it proves nothing.
      </p>
      <Area
        aria-label='The text of the file'
        value={text}
        spellCheck={false}
        placeholder={mono ? '2026-10-14 02:11 ...' : 'Write or paste it here'}
        onChange={(event) => setText(event.target.value)}
        onCopy={copyMarked(kind, story)}
        className={cn(
          'mt-4 min-h-48 rounded-lg border bg-white/70 p-3 dark:bg-black/20',
          RULE,
          mono ? 'font-mono text-[13px] leading-6' : 'text-[16px] leading-7'
        )}
      />
      {trouble && (
        <p role='alert' className={cn('mt-3 text-[15px]', RED)}>
          {trouble}
        </p>
      )}
      <div className='mt-4 flex flex-wrap gap-2'>
        {dirty && (
          <Button
            kind='ink'
            disabled={!text.trim() || !!busy}
            onClick={() => void save().then((p) => p && toast('Saved in Files, under Proof'))}
          >
            {busy === 'saving' ? 'Saving' : 'Save'}
          </Button>
        )}
        {proof && !dirty && (
          <>
            <Button
              kind='ink'
              onClick={() =>
                void share({
                  media: vfsUrl(proof.volume, proof.path),
                  title: proof.name,
                  ...(proof.picture && { picture: vfsUrl(proof.volume, proof.picture) })
                })
              }
            >
              Send
            </Button>
            {proof.picture && (
              <Button
                onClick={() =>
                  openApp(
                    'x',
                    `/compose/post?media=${encodeURIComponent(vfsUrl(proof.volume, proof.picture!))}`
                  )
                }
              >
                Post on X as a picture
              </Button>
            )}
          </>
        )}
      </div>
      {proof?.picture && !dirty && (
        <Field label='The picture of it'>
          <Picture url={vfsUrl(proof.volume, proof.picture)} alt={`${proof.name} as a picture`} />
        </Field>
      )}
      {!proof && (
        <TextLink className='mt-4' onClick={() => setOpen(false)}>
          Ask for something else
        </TextLink>
      )}
    </div>
  );
}
