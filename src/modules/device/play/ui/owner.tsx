import { useState } from 'react';
import { clock } from '@/kernel/clock';
import { toast } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { shortDate } from '@/ui/format';
import { useHoldings } from '@/world/holdings';
import { Alert, Btn } from '../../shared/kit';
import { answerReview, bossOf, changeApp, changed, takeOff } from '../changed';
import type { StoreApp } from '../catalogue';

/* What the company behind an app has on its page: the Play Console, as small as it can be. */

/** The player runs the company that made the app. */
export function useMade(appId: string): boolean {
  useHoldings();
  return !!bossOf(appId);
}
const FIELD =
  'mt-1 w-full rounded-lg border border-(--line) bg-transparent px-3 py-2 text-base leading-6 outline-none focus:border-(--primary)';

export function Owner({ app }: { app: StoreApp }): React.JSX.Element {
  const off = changed.use((s) => !!s.byApp[app.id]?.off);
  const [form, setForm] = useState<{ summary: string; description: string }>();
  const [sure, setSure] = useState(false);
  return (
    <section className='mx-6 mt-6 rounded-2xl border border-(--line) p-4 text-sm @3xl:mx-18'>
      <h2 className='font-google text-base font-medium'>Your app</h2>
      <p className='pt-1 text-(--sub)'>
        {off
          ? 'It is not in the store: nobody can install it. Who has it keeps it.'
          : 'It is in the store. What you change here everybody sees at once.'}
      </p>
      {form ? (
        <form
          className='space-y-3 pt-3'
          onSubmit={(event) => {
            event.preventDefault();
            changeApp(app.id, (one) => {
              one.summary = form.summary.trim();
              one.description = form.description.trim();
            });
            setForm(undefined);
            toast('Store page updated');
          }}
        >
          <label className='block'>
            Short description
            <input
              value={form.summary}
              maxLength={80}
              onChange={({ target }) => setForm({ ...form, summary: target.value })}
              className={FIELD}
            />
          </label>
          <label className='block'>
            Full description
            <textarea
              value={form.description}
              rows={6}
              maxLength={4000}
              onChange={({ target }) => setForm({ ...form, description: target.value })}
              className={FIELD}
            />
          </label>
          <div className='flex justify-end gap-2'>
            <Btn onClick={() => setForm(undefined)}>Cancel</Btn>
            <Btn look='filled' type='submit' disabled={!form.summary.trim() || !form.description.trim()}>
              Save
            </Btn>
          </div>
        </form>
      ) : (
        <div className='flex flex-wrap gap-2 pt-3'>
          <Btn
            look='outlined'
            onClick={() => setForm({ summary: app.store.summary, description: app.store.description })}
          >
            Edit store page
          </Btn>
          <Btn look='outlined' onClick={() => (off ? takeOff(app.id, false) : setSure(true))}>
            {off ? 'Publish again' : 'Unpublish'}
          </Btn>
        </div>
      )}
      <Alert
        open={sure}
        onClose={() => setSure(false)}
        title={`Unpublish ${app.name}?`}
        actions={
          <>
            <Btn onClick={() => setSure(false)}>Cancel</Btn>
            <Btn
              onClick={() => {
                takeOff(app.id, true);
                setSure(false);
              }}
            >
              Unpublish
            </Btn>
          </>
        }
      >
        Nobody will find it or install it until you publish it again.
      </Alert>
    </section>
  );
}

/** What the developer answered, and for the developer the field to do it. */
export function Answer({ app, reviewId }: { app: StoreApp; reviewId: string }): React.JSX.Element | null {
  const made = useMade(app.id);
  const reply = changed.use((s) => s.byApp[app.id]?.replies[reviewId]);
  const [text, setText] = useState<string>();
  if (!made && !reply) return null;
  return (
    <div className='mt-3 rounded-lg bg-(--high) p-3 text-sm'>
      {text !== undefined ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            answerReview(app.id, reviewId, text);
            setText(undefined);
          }}
        >
          <textarea
            value={text}
            rows={3}
            maxLength={350}
            aria-label='Your answer'
            onChange={({ target }) => setText(target.value)}
            className={FIELD}
          />
          <div className='flex justify-end gap-2 pt-2'>
            <Btn onClick={() => setText(undefined)}>Cancel</Btn>
            <Btn look='filled' type='submit'>
              Publish
            </Btn>
          </div>
        </form>
      ) : (
        <>
          {reply && (
            <>
              <p className='flex justify-between gap-2 text-xs text-(--sub)'>
                <b className='text-(--text)'>
                  {app.store.developer} <SimMark provenance='simulated' />
                </b>
                {shortDate(reply.at, clock.now())}
              </p>
              <p className='pt-1 leading-5 break-words whitespace-pre-wrap'>{reply.text}</p>
            </>
          )}
          {made && (
            <Btn className='-ml-3' onClick={() => setText(reply?.text ?? '')}>
              {reply ? 'Edit answer' : 'Answer as developer'}
            </Btn>
          )}
        </>
      )}
    </div>
  );
}
