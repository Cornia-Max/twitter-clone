import { useEffect, useState } from 'react';
import cn from 'clsx';
import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { Spinner } from '@/ui/spinner';
import { checkNameIn } from '@/world/companies/register';
import { homeAddress, legalNameOf, register } from '../engine';
import type { Sheet as Country } from '@/world/companies';
import { QUIET } from './look';
import { Link, Row, Sheet } from './parts';
import type { Kind } from '../engine/state';

const SYSTEM = `You name companies. Seven names for the one described: short, easy to say on the phone, easy to spell after hearing them once, clearly different from one another in kind (a plain word, a joined word, a place or person, something from the work itself). No name of an existing company or product, no Greek letters, no "AI", "Tech", "Solutions", "Labs" or "Nova", no wordplay that needs explaining. Only the name, without LLC or Inc.`;

/** Only for those who ask: some names, of which the register would take each. */
export function Ideas({
  what,
  tried,
  kind,
  country,
  onPick,
  onClose
}: {
  what: string;
  tried: string;
  kind: Kind;
  country?: Country;
  onPick: (name: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [names, setNames] = useState<string[]>();
  const [trouble, setTrouble] = useState(
    brainAvailable('live') ? '' : 'Claude is not available right now. The name is yours to find.'
  );
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!brainAvailable('live')) return;
    const stop = new AbortController();
    void (async () => {
      try {
        const answer = await brain.json({
          task: 'company.names',
          lane: 'live',
          system: SYSTEM,
          prompt: `<what_it_does>${what.slice(0, 300) || 'not said yet'}</what_it_does>\n<their_own_idea>${tried.slice(0, 60) || 'none'}</their_own_idea>\n<where>${homeAddress()}</where>\nAttempt ${round + 1}.`,
          schema: z.object({ names: z.array(z.string()).describe('7 names') }),
          maxTokens: 400,
          signal: stop.signal
        });
        const wanted = answer.names.map((n) => n.trim().slice(0, 40)).filter(Boolean);
        const verdicts = await Promise.all(
          wanted.map((name) =>
            country ? checkNameIn(country, name) : register()?.checkName(legalNameOf(name, kind), kind)
          )
        );
        if (!stop.signal.aborted)
          setNames(wanted.filter((_, i) => verdicts[i]?.state === 'free' && !verdicts[i]?.near));
      } catch {
        if (!stop.signal.aborted) setTrouble('No names came back. Try it once more.');
      }
    })();
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once per round, not while they type behind it
  }, [round]);
  return (
    <Sheet
      title='Free names'
      onClose={onClose}
      action={
        (names || trouble) &&
        brainAvailable('live') && (
          <Link
            onClick={() => {
              setNames(undefined);
              setTrouble('');
              setRound(round + 1);
            }}
          >
            More
          </Link>
        )
      }
    >
      {trouble ? (
        <p className={cn('px-6 py-6 text-[15px]', QUIET)}>{trouble}</p>
      ) : !names ? (
        <p role='status' className={cn('flex items-center gap-3 px-6 py-8 text-[15px]', QUIET)}>
          <Spinner size={18} /> Thinking of names and asking the register
        </p>
      ) : (
        names.map((name) => <Row key={name} title={name} onClick={() => onPick(name)} />)
      )}
    </Sheet>
  );
}
