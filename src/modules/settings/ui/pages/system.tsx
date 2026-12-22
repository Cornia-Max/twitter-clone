import { useState } from 'react';
import {
  Archive,
  Calendar,
  CircleArrowDown,
  Globe,
  HeartHandshake,
  Info,
  RotateCcw,
  ShieldCheck
} from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { world } from '@/kernel/world';
import { os } from '@/os/api';
import { reload, update } from '@/os/shell/updates';
import { player, usePlayer } from '@/world/player';
import { settings } from '@/world/settings';
import { fullDate, timeAgo } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { Button, MaterialDialog, TextField } from '../../shared/controls';
import { RealLink } from '../../shared/key-form';
import { Cell, Group, Line, Page, RadioRow, Row, useNav } from '../kit';
import { versionName } from './update';

const NAVIGATION = [
  { id: 'gestures', title: 'Gesture navigation', detail: 'Swipe up to go home, from the side to go back' },
  { id: 'buttons', title: '3-button navigation', detail: 'Back, Home and Recents at the bottom' }
] as const;
const UNITS = [
  { id: 'auto', title: 'Automatic', detail: 'As usual where you live' },
  { id: 'metric', title: 'Metric', detail: 'Celsius, kilometres' },
  { id: 'imperial', title: 'Imperial', detail: 'Fahrenheit, miles' }
] as const;

export function SystemPage(): React.JSX.Element {
  const units = settings.use((s) => s.units);
  const navigation = os.use((s) => s.navigation);
  const now = useNow(SECOND);
  const ready = update.use((s) => s.ready);
  return (
    <Page title='System'>
      <Group>
        <Row
          to='/system/update'
          icon={<Line>{<CircleArrowDown />}</Line>}
          title='System update'
          detail={ready ? 'Update ready' : 'Your phone is up to date'}
        />
      </Group>
      <Group
        title='Date & time'
        note='The time in this world is the real time, unless you skip ahead or let it run faster in Speed & time.'
      >
        <Row
          icon={<Line>{<Calendar />}</Line>}
          title={new Date(now).toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit'
          })}
          detail={`${new Date(now).toLocaleDateString([], { dateStyle: 'full' })} · ${Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}`}
        />
      </Group>
      <Group title='Navigation mode' role='radiogroup' label='Navigation mode'>
        {NAVIGATION.map(({ id, title, detail }) => (
          <RadioRow
            key={id}
            title={title}
            detail={detail}
            on={navigation === id}
            onSelect={() => os.set((s) => void (s.navigation = id))}
          />
        ))}
      </Group>
      <Group title='Units' role='radiogroup' label='Units'>
        {UNITS.map(({ id, title, detail }) => (
          <RadioRow
            key={id}
            title={title}
            detail={detail}
            on={units === id}
            onSelect={() => settings.set((s) => void (s.units = id))}
          />
        ))}
      </Group>
      <Group>
        <Row
          to='/data'
          icon={<Line>{<Archive />}</Line>}
          title='Backup & erase'
          detail='Export, import, start over'
        />
        <Row
          icon={<Line>{<RotateCcw />}</Line>}
          title='Restart phone'
          detail='Reloads the page. Nothing is lost'
          onClick={() => void reload()}
        />
      </Group>
    </Page>
  );
}

function NameDialog({ open, close }: { open: boolean; close: () => void }): React.JSX.Element {
  const me = player.get().me;
  const [first, setFirst] = useState(me?.firstName ?? '');
  const [last, setLast] = useState(me?.lastName ?? '');
  const save = (): void => {
    if (!first.trim()) return;
    player.set((s) => void (s.me && Object.assign(s.me, { firstName: first.trim(), lastName: last.trim() })));
    close();
  };
  return (
    <MaterialDialog
      open={open}
      onClose={close}
      title='Your name'
      actions={
        <>
          <Button look='text' size='s' onClick={close}>
            Cancel
          </Button>
          <Button size='s' disabled={!first.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <form
        className='flex flex-col gap-4 pt-2'
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField
          label='First name'
          maxLength={40}
          value={first}
          onChange={(e) => setFirst(e.target.value)}
        />
        <TextField label='Last name' maxLength={60} value={last} onChange={(e) => setLast(e.target.value)} />
        <button type='submit' hidden />
        <p>Accounts, cards and contracts you already have keep the old name.</p>
      </form>
    </MaterialDialog>
  );
}

export function AboutPage(): React.JSX.Element {
  const me = usePlayer();
  const bornAt = world.use((s) => s.bornAt);
  const [naming, setNaming] = useState(false);
  return (
    <Page title='About phone'>
      {me && (
        <Group title='Basic info'>
          <Row
            title='Name'
            detail={`${me.firstName} ${me.lastName}`.trim()}
            onClick={() => setNaming(true)}
          />
          <Row title='Phone number' detail={me.phone} />
          <Row
            title='Birthday'
            detail={new Date(`${me.birthday}T12:00`).toLocaleDateString('en-US', { dateStyle: 'long' })}
          />
        </Group>
      )}
      <Group title='Device'>
        <Row title='Model' detail='Mirrorworld, a simulated phone' />
        <Row title='Android version' detail='Looks like 16. There is no Android inside' />
        <Row
          title='In use since'
          detail={bornAt ? `${fullDate(bornAt)} (${timeAgo(bornAt, { style: 'long' })})` : 'Today'}
        />
        <Row to='/system/update' title='Version' detail={versionName()} />
        <Row to='/system/whats-new' title='What is new' detail='What came with the last updates' />
      </Group>
      <Group title='Legal'>
        <Row
          to='/about/safety'
          icon={<Line>{<ShieldCheck />}</Line>}
          title='Safety'
          detail='What is real, what is not, and what leaves this browser'
        />
        <Row
          to='/about/services'
          icon={<Line>{<Globe />}</Line>}
          title='Outside services'
          detail='Who gets a request from this app, and what it says'
        />
        <Row
          to='/about/credits'
          icon={<Line>{<HeartHandshake />}</Line>}
          title='Credits and trademarks'
          detail='Open source, and who this is not made by'
        />
      </Group>
      {naming && <NameDialog open close={() => setNaming(false)} />}
    </Page>
  );
}

const Text = ({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element => (
  <Cell>
    <h2 className='text-[16px]'>{title}</h2>
    <div className='mt-1.5 flex flex-col gap-2.5 text-[14px] leading-[21px] text-(--m-sub)'>{children}</div>
  </Cell>
);

export function SafetyPage(): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <Page title='Safety'>
      <Group>
        <Text title='Who is speaking'>
          <p>
            Real organisations and public figures are played by Claude. Whatever it says in a real name
            carries the mark <SimMark provenance='simulated' className='mx-0.5' /> next to it. They did not
            say it, do not know about it and may disagree with it. Do not pass it on as real.
          </p>
          <p>People without a real counterpart are invented, even if a name or address happens to exist.</p>
          <p>Mirrored posts, articles and pages are real and link to where they come from.</p>
        </Text>
        <Text title='What leaves this browser'>
          <p>
            To Anthropic, with your key: the texts Claude needs to answer, such as posts, messages, names and
            your city.
          </p>
          <p>
            To the server of this app: which public pages, profiles, places and prices to look up, and your X
            token if you entered one. It passes these on and keeps no profile of you.
          </p>
          <p>
            To the original sites: pictures and videos in mirrored posts and pages load straight from them, so
            they see your address on the internet, as on any visit. The same goes for maps, routes, fonts and
            a few other helpers.
          </p>
          <p>
            <button
              className='font-medium text-(--m-accent) underline-offset-4 hover:underline'
              onClick={() => navigate('/about/services')}
            >
              Every outside service, and what it sees
            </button>
          </p>
          <p>
            Code you run in the terminal or a notebook can fetch the addresses you give it. Apart from that,
            no mail is sent, no call is made, no order is placed and no post is published in the real world.
          </p>
        </Text>
        <Text title='Keep real things out'>
          <p>
            Never enter real passwords, card numbers or identity documents. Forms refuse real card numbers,
            but they cannot recognise everything.
          </p>
        </Text>
        <Text title='Not advice'>
          <p>
            Banks, courts, doctors, investors and lawyers in here are simulated, and money is not real. Do not
            base real decisions on them.
          </p>
        </Text>
        <Text title='If it stops being fun'>
          <p>
            Characters can be harsh, and you can lose everything. It is a simulation: put it away whenever you
            want. If something here or outside weighs on you, please talk to a real person.{' '}
            <RealLink href='https://findahelpline.com'>Find a helpline near you</RealLink>
          </p>
        </Text>
      </Group>
    </Page>
  );
}

export function CreditsPage(): React.JSX.Element {
  return (
    <Page title='Credits and trademarks'>
      <Group>
        <Text title='Not affiliated'>
          <p>
            Mirrorworld is a private, unofficial simulation. It is not made, sponsored or endorsed by X Corp.,
            Google, Anthropic, Hugging Face, Discord, or any other company that appears in it.
          </p>
          <p>
            Names, logos and product designs belong to their owners. They are shown only so that you recognise
            what is being simulated.
          </p>
        </Text>
        <Text title='Where it started'>
          <p>
            Built on “twitter-clone” by ccrsxx.{' '}
            <RealLink href='https://github.com/ccrsxx/twitter-clone'>Source on GitHub</RealLink>
          </p>
          <p>MIT License. Copyright (c) 2022 ccrsxx</p>
          <p className='text-[12px] leading-[17px]'>
            Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
            associated documentation files (the &quot;Software&quot;), to deal in the Software without
            restriction, including without limitation the rights to use, copy, modify, merge, publish,
            distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
            Software is furnished to do so, subject to the following conditions:
          </p>
          <p className='text-[12px] leading-[17px]'>
            The above copyright notice and this permission notice shall be included in all copies or
            substantial portions of the Software.
          </p>
          <p className='text-[12px] leading-[17px]'>
            THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
            INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE
            AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
            DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
            OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
          </p>
        </Text>
        <Text title='Open source inside'>
          <p>
            React, Next.js, Tailwind CSS, Framer Motion, Immer, CodeMirror, xterm.js, Lucide, Heroicons,
            Simple Icons, fflate, DOMPurify, marked, Mozilla Readability and Zod, under their MIT, ISC, Apache
            2.0 and CC0 licences.
          </p>
          <p>
            Typefaces: Google Sans Flex, Roboto Flex, Inter, Source Sans 3, JetBrains Mono and IBM Plex Mono,
            under the SIL Open Font License.
          </p>
        </Text>
        <Text title='Data'>
          <p>
            Weather, places, news, encyclopedia articles and prices come from public sources and are shown
            with a link or credit where they appear.
          </p>
        </Text>
      </Group>
      <p className='flex items-center justify-center gap-2 text-[13px] text-(--m-sub)'>
        <Info size={16} /> The people in it are played by Claude.
      </p>
    </Page>
  );
}
