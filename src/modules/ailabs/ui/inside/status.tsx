import { useState } from 'react';
import { clock, DAY, useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { declareIncident, incidentsOf, isOpen, PAGES, statusBook, updateIncident } from '../../engine/status';
import { FIELD, Main, TextLink } from '../chat/kit';
import { Select } from '../console/kit';
import { Body, Labelled, Part, useLab } from './kit';
import type { Impact, Incident, Stage } from '../../engine/status';

const STAGES: [Stage, string][] = [
  ['identified', 'We found the cause'],
  ['monitoring', 'Mostly working again'],
  ['investigating', 'Still looking'],
  ['resolved', 'Over']
];
const STAGE: Record<Stage, string> = {
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved'
};

const Updates = ({ incident }: { incident: Incident }): React.JSX.Element => (
  <ul className='mt-2 grid gap-2 text-[14px] leading-5'>
    {incident.updates.map(({ at, stage, text }) => (
      <li key={`${at}${stage}`}>
        <span className='font-medium'>{STAGE[stage]}</span> {text}{' '}
        <span className='text-[13px] text-(--soft)'>{timeAgo(at, { style: 'long' })}</span>
      </li>
    ))}
  </ul>
);

function Open({ incident }: { incident: Incident }): React.JSX.Element {
  const [stage, setStage] = useState<Stage>('identified');
  const [text, setText] = useState('');
  return (
    <li className='border-b border-(--line) py-5 last:border-0'>
      <p className='text-[16px] leading-6 font-medium'>{incident.title}</p>
      <p className='text-[13px] text-(--danger)'>{incident.components.join(', ')}</p>
      <Updates incident={incident} />
      <form
        className='mt-4 grid gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          updateIncident(incident.id, stage, text.trim());
          setText('');
          toast(stage === 'resolved' ? 'Closed' : 'It is on the status page');
        }}
      >
        <Select
          label='Where things stand'
          value={stage}
          options={STAGES}
          onChange={(v) => setStage(v as Stage)}
        />
        <textarea
          rows={2}
          value={text}
          maxLength={500}
          aria-label='What the status page says'
          placeholder='What the status page says'
          onChange={(event) => setText(event.target.value)}
          className={FIELD}
        />
        <Main type='submit' className='justify-self-start' disabled={!text.trim()}>
          {stage === 'resolved' ? 'Close the incident' : 'Post the update'}
        </Main>
      </form>
    </li>
  );
}

/** The status page from the inside: say that something is broken, keep people informed, say that it is over. */
export function Status(): React.JSX.Element {
  const { lab } = useLab();
  statusBook.use((s) => s.caused);
  useNow(30_000);
  // Not the time of the last tick: what was declared a second ago has to be here already.
  const now = clock.now();
  const page = PAGES.find(({ labId }) => labId === lab.id);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [impact, setImpact] = useState<Impact>('major');
  const [components, setComponents] = useState<string[]>([]);
  if (!page)
    return (
      <Body title='Status' text={`${lab.name} has no status page here.`}>
        {null}
      </Body>
    );
  const all = incidentsOf(page.host, 14, now);
  const open = all.filter(isOpen);
  const running = all.filter((entry) => !isOpen(entry) && entry.to > now);
  const past = all.filter(({ to }) => to <= now && to > now - 14 * DAY).slice(0, 5);
  const toggle = (name: string, on: boolean): void =>
    setComponents(on ? [...components, name] : components.filter((entry) => entry !== name));
  return (
    <Body
      title='Status'
      text={`What you declare here is on ${page.host} at once, and that part of the product fails until you close it.`}
      aside={
        <TextLink className='text-[14px]' onClick={() => openUrl(`https://${page.host}`)}>
          See the page
        </TextLink>
      }
    >
      {(open.length > 0 || running.length > 0) && (
        <Part title='Going on now'>
          <ul>
            {open.map((incident) => (
              <Open key={incident.id} incident={incident} />
            ))}
            {running.map((incident) => (
              <li key={incident.id} className='border-b border-(--line) py-5 last:border-0'>
                <p className='text-[16px] leading-6 font-medium'>{incident.title}</p>
                <Updates incident={incident} />
                <p className='mt-2 text-[13px] text-(--soft)'>The people on call are on it.</p>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <Part title='Declare an incident'>
        <form
          className='grid gap-5 py-5'
          onSubmit={(event) => {
            event.preventDefault();
            declareIncident(page.host, { title: title.trim(), impact, components, text: text.trim() });
            setTitle('');
            setText('');
            setComponents([]);
            toast('It is on the status page');
          }}
        >
          <Labelled label='What is wrong'>
            <input
              value={title}
              maxLength={120}
              placeholder={`Elevated errors on ${page.components[0]}`}
              onChange={(event) => setTitle(event.target.value)}
              className={FIELD}
            />
          </Labelled>
          <fieldset>
            <legend className='mb-1 font-medium'>What it touches</legend>
            {page.components.map((name) => (
              <label key={name} className='flex min-h-9 cursor-pointer items-center gap-2.5 text-[15px]'>
                <input
                  type='checkbox'
                  checked={components.includes(name)}
                  onChange={(event) => toggle(name, event.target.checked)}
                  className='size-4.5 accent-(--button)'
                />
                {name}
              </label>
            ))}
          </fieldset>
          <Labelled label='How bad'>
            <Select
              label='How bad'
              value={impact}
              options={[
                ['minor', 'Some requests fail'],
                ['major', 'About half of them fail'],
                ['critical', 'Almost nothing works']
              ]}
              onChange={(value) => setImpact(value as Impact)}
            />
          </Labelled>
          <Labelled label='First words to customers'>
            <textarea
              rows={2}
              value={text}
              maxLength={500}
              onChange={(event) => setText(event.target.value)}
              className={FIELD}
            />
          </Labelled>
          <Main
            type='submit'
            className='justify-self-start'
            disabled={!title.trim() || !text.trim() || !components.length}
          >
            Declare it
          </Main>
        </form>
      </Part>
      {past.length > 0 && (
        <Part title='Lately'>
          <ul>
            {past.map((incident) => (
              <li
                key={incident.id}
                className='flex justify-between gap-4 border-b border-(--line) py-3 last:border-0'
              >
                <span>{incident.title}</span>
                <span className='shrink-0 text-[13px] text-(--soft)'>
                  {timeAgo(incident.from, { style: 'long' })}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </Body>
  );
}
