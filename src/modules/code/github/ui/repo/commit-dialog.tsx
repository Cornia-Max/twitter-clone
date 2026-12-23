import { useState } from 'react';
import { me } from '../../engine/account';
import { letThrough } from '../../engine/protection';
import { Button, Check, Field, Flash, Modal, areaClass, inputClass } from '../kit';
import { useRepo } from './context';
import { ExcusePicker } from './excuse';
import type { Excuse, Held } from '../../engine/protection';

export interface CommitChoice {
  message: string;
  /** A new branch, for a pull request. */
  newBranch?: string;
}

export interface Refused {
  error: string;
  /** Secrets that were found in it. */
  held?: Held[];
}

/** "Commit changes": message, description, and where it goes. */
export function CommitDialog({
  open,
  onClose,
  branch,
  suggestion,
  onCommit
}: {
  open: boolean;
  onClose: () => void;
  branch: string;
  suggestion: string;
  onCommit: (choice: CommitChoice) => Promise<Refused | null>;
}): React.JSX.Element {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [direct, setDirect] = useState(true);
  const [name, setName] = useState(() => `${me()?.username ?? 'user'}-patch-1`);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [excuse, setExcuse] = useState<Excuse | null>(null);
  const { repo } = useRepo();
  const [secret] = refused?.held ?? [];
  const allow = (): void => {
    if (!repo.own || !excuse) return;
    for (const { id } of refused?.held ?? []) letThrough(repo.own, id, excuse);
    setRefused(null);
    setExcuse(null);
  };
  const commit = async (): Promise<void> => {
    setBusy(true);
    setRefused(null);
    const message = `${title.trim() || suggestion}${body.trim() ? `\n\n${body.trim()}` : ''}`;
    setRefused(await onCommit({ message, newBranch: direct ? undefined : name.trim() }));
    setBusy(false);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={direct ? 'Commit changes' : 'Propose changes'}
      footer={
        <>
          <Button
            onClick={() => {
              setRefused(null);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button
            look='primary'
            busy={busy}
            disabled={!!secret || (!direct && !name.trim())}
            onClick={() => void commit()}
          >
            {direct ? 'Commit changes' : 'Propose changes'}
          </Button>
        </>
      }
    >
      <div className='grid gap-4'>
        {secret ? (
          <Flash tone='danger' icon='shield-lock'>
            <b className='font-semibold'>
              Secret scanning found a {secret.type} secret on line {secret.line}
            </b>
            <p className='mt-1 mb-3'>
              Allowing this secret risks exposure. Instead, consider removing the secret from {secret.path}{' '}
              and from this commit.
            </p>
            <ExcusePicker value={excuse} onChange={setExcuse} />
            <Button size='sm' look='danger' className='mt-3' disabled={!excuse} onClick={allow}>
              Allow Secret
            </Button>
          </Flash>
        ) : (
          refused && (
            <Flash tone='danger' icon='alert'>
              {refused.error}
            </Flash>
          )
        )}
        <Field
          label='Commit message'
          value={title}
          placeholder={suggestion}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Field label='Extended description'>
          {(id) => (
            <textarea
              id={id}
              rows={4}
              value={body}
              placeholder='Add an optional extended description…'
              onChange={(e) => setBody(e.target.value)}
              className={areaClass}
            />
          )}
        </Field>
        <div className='grid gap-2'>
          <Check
            type='radio'
            name='where'
            checked={direct}
            onChange={() => setDirect(true)}
            label={
              <span className='font-normal'>
                Commit directly to the{' '}
                <code className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link)'>
                  {branch}
                </code>{' '}
                branch
              </span>
            }
          />
          <Check
            type='radio'
            name='where'
            checked={!direct}
            onChange={() => setDirect(false)}
            label={
              <span className='font-normal'>
                Create a <b className='font-semibold'>new branch</b> for this commit and start a pull request
              </span>
            }
          />
          {!direct && (
            <input
              aria-label='Name of the new branch'
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
