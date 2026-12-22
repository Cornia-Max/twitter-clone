import { useState } from 'react';
import { ArrowDownLeft, Landmark, PencilLine } from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { bringCashTo, CAPITAL, inDollars, mainChecking, MOST_CAPITAL, readAmount } from '@/world/capital';
import { liquidCents, money } from '@/world/money';
import { BrandLogo } from '@/ui/brand-logo';
import { plural } from '@/ui/format';
import { Button, MaterialDialog, TextField } from '../../shared/controls';
import { Cell, Group, Line, Page, Row } from '../kit';
import type { Cents } from '@/contracts/common';

/** Everything the player can spend, wherever it is. */
export const useCash = (): Cents => money.use(() => liquidCents());

export function CashPage(): React.JSX.Element {
  const cash = useCash();
  const { count, account } = money.use((s) => ({
    count: Object.values(s.accounts).filter(
      (a) => a.status !== 'closed' && ['checking', 'savings', 'wallet', 'merchant'].includes(a.kind)
    ).length,
    account: mainChecking(s.accounts)
  }));
  const [goal, setGoal] = useState<Cents | null>(null);
  const [typing, setTyping] = useState(false);
  const missing = goal === null ? 0 : Math.max(0, goal - cash);

  const add = (): void => {
    const came = goal === null ? 0 : bringCashTo(goal);
    setGoal(null);
    if (came) toast(`${inDollars(came)} arrived in your account`);
  };

  return (
    <Page title='Cash'>
      <Group>
        <Cell className='py-6!'>
          <p className='text-[14px] text-(--m-sub)'>In your accounts</p>
          <p className='mt-1 text-[32px] leading-10 break-words tabular-nums'>{inDollars(cash)}</p>
          <p className='mt-1 text-[14px] text-(--m-sub)'>{plural(count, 'account')}, without credit</p>
        </Cell>
        <Row
          icon={<BrandLogo brand='chase' size={40} variant='tile' className='rounded-full!' />}
          title='Open your bank'
          onClick={() => openApp('bank')}
        />
      </Group>
      <Group
        title='Bring it up to'
        note='You get what is missing to that amount. It is your own money: no income, no tax, no debt. Nothing is ever taken away.'
      >
        {CAPITAL.map((cents) => (
          <Row
            key={cents}
            icon={<Line>{<ArrowDownLeft />}</Line>}
            title={inDollars(cents)}
            detail={cash >= cents ? 'You have that already' : `Adds ${inDollars(cents - cash)}`}
            disabled={cash >= cents}
            onClick={() => setGoal(cents)}
          />
        ))}
        <Row
          icon={<Line>{<PencilLine />}</Line>}
          title='Another amount'
          detail={`Up to ${inDollars(MOST_CAPITAL)}`}
          disabled={cash >= MOST_CAPITAL}
          onClick={() => setTyping(true)}
        />
      </Group>
      {typing && (
        <AmountDialog
          cash={cash}
          onClose={() => setTyping(false)}
          onChoose={(cents) => {
            setTyping(false);
            setGoal(cents);
          }}
        />
      )}
      <MaterialDialog
        open={goal !== null}
        onClose={() => setGoal(null)}
        icon={<Landmark size={26} />}
        title={`Bring your cash up to ${inDollars(goal ?? 0)}?`}
        actions={
          <>
            <Button look='text' size='s' onClick={() => setGoal(null)}>
              Cancel
            </Button>
            <Button size='s' data-autofocus disabled={!missing} onClick={add}>
              Add
            </Button>
          </>
        }
      >
        <p>This is a setting of the game. Nobody in the world will ask where it comes from.</p>
        <p className='mt-3'>
          {inDollars(missing)} arrives by wire in{' '}
          {account ? `${account.name} (...${account.number.slice(-4)})` : 'a new Chase account'} right away.
        </p>
      </MaterialDialog>
    </Page>
  );
}

function AmountDialog({
  cash,
  onClose,
  onChoose
}: {
  cash: Cents;
  onClose: () => void;
  onChoose: (cents: Cents) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cents = readAmount(text);
  const next = (): void => {
    if (cents === null) return setError('Enter an amount in dollars, such as 25,000,000 or 25M.');
    if (cents > MOST_CAPITAL) return setError(`At most ${inDollars(MOST_CAPITAL)}.`);
    if (cents <= cash) return setError(`You have ${inDollars(cash)} already. Enter more than that.`);
    onChoose(cents);
  };
  return (
    <MaterialDialog
      open
      onClose={onClose}
      title='Another amount'
      actions={
        <>
          <Button look='text' size='s' onClick={onClose}>
            Cancel
          </Button>
          <Button size='s' onClick={next}>
            Next
          </Button>
        </>
      }
    >
      <form
        noValidate
        className='pt-2'
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <TextField
          label='Dollars in your accounts'
          inputMode='text'
          autoComplete='off'
          autoFocus
          value={text}
          error={error}
          hint={cents === null ? 'For example 25,000,000 or 25M' : inDollars(cents)}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
      </form>
    </MaterialDialog>
  );
}
