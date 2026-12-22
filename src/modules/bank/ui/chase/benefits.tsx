import { useState } from 'react';
import { Gift, Sparkles } from 'lucide-react';
import { usd } from '@/world/money';
import { fundingAccounts, productOf } from '../../engine/accounts';
import { isCreditCard, pointsEarned, pointsLeft, redeemPoints } from '../../engine/credit-card';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { useChase } from './home';
import {
  Button,
  Card,
  Choice,
  Done,
  Empty,
  Facts,
  Field,
  Row,
  Screen,
  title,
  useNav,
  useProblem
} from './kit';

export function Benefits(): React.JSX.Element {
  const { navigate } = useNav();
  const cards = useChase().filter((a) => isCreditCard(a));
  const earning = cards.filter((a) => productOf(a)?.rewardBps);
  const total = earning.reduce((s, a) => s + pointsLeft(a), 0);
  return (
    <div className='h-full overflow-y-auto bg-[#f5f7f8]'>
      <div className='mx-auto max-w-[620px] px-4 pb-8'>
        <h1 className='py-4 text-[21px] font-semibold'>Benefits</h1>
        <Card className='bg-linear-to-br! from-[#0a4386] to-[#0a74da] text-white'>
          <div className='p-6'>
            <p className='flex items-center gap-2 text-[14px]'>
              <Sparkles className='size-4.5' strokeWidth={1.5} /> Ultimate Rewards
            </p>
            <p className='pt-3 text-[42px] leading-none font-light'>{total.toLocaleString('en-US')}</p>
            <p className='pt-2 text-[14px]'>points, worth {usd(total)} as cash back</p>
          </div>
        </Card>
        <Card className='mt-4'>
          {earning.map((a) => (
            <Row
              key={a.id}
              icon={<Gift strokeWidth={1.5} />}
              detail={`${pointsEarned(a).toLocaleString('en-US')} earned so far, ${(productOf(a)!.rewardBps / 100).toFixed(1)} per dollar`}
              value={pointsLeft(a).toLocaleString('en-US')}
              onClick={() => navigate(`/benefits/redeem/${a.id}`)}
            >
              {title(a)}
            </Row>
          ))}
          {!earning.length && (
            <Empty title='No card with rewards yet'>
              Purchases with Freedom Unlimited, Sapphire Preferred and Ink earn points once they post.
              <Button className='mt-5' onClick={() => navigate('/open')}>
                See cards
              </Button>
            </Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

export function Redeem({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const account = useMoney((s) => s.accounts[id]);
  bank.use((s) => s.cards);
  const targets = useMoney((s) => fundingAccounts('chase', s as never));
  const left = account ? pointsLeft(account) : 0;
  const [points, setPoints] = useState('');
  const [to, setTo] = useState(targets[0]?.id ?? id);
  const [done, setDone] = useState<number>();
  const [problem, setProblem] = useProblem();
  if (!account)
    return (
      <Screen title='Redeem'>
        <Empty title='This card is no longer open' />
      </Screen>
    );
  if (done)
    return (
      <Screen title='Redeem'>
        <Done
          title={`${usd(done)} is on its way to your account.`}
          actions={<Button onClick={() => navigate('/benefits', { replace: true })}>Done</Button>}
        >
          <Facts
            rows={[
              ['Points used', done.toLocaleString('en-US')],
              ['Points left', left.toLocaleString('en-US')]
            ]}
          />
        </Done>
      </Screen>
    );
  const wanted = Number(points.replace(/\D/g, '')) || 0;
  return (
    <Screen
      title='Redeem points'
      cancel='/benefits'
      footer={
        <Button
          disabled={!wanted}
          onClick={() =>
            wanted > left
              ? setProblem(`You have ${left.toLocaleString('en-US')} points.`)
              : redeemPoints(id, wanted, to)
                ? setDone(wanted)
                : setProblem('This account cannot take the payment.')
          }
        >
          Get {usd(wanted)}
        </Button>
      }
    >
      <p className='px-4 pt-5 text-[15px]'>
        {title(account)} has <b>{left.toLocaleString('en-US')} points</b>. 100 points are $1.
      </p>
      <Field
        label='Points'
        value={points}
        onChange={(v) => (setPoints(v.replace(/\D/g, '')), setProblem(null))}
        inputMode='numeric'
        error={problem}
        hint={
          <button type='button' className='text-[#0060f0]' onClick={() => setPoints(String(left))}>
            Use all points
          </button>
        }
      />
      <Choice
        label='Cash back to'
        value={to}
        options={[
          ...targets.map((a) => ({ value: a.id, label: title(a) })),
          { value: id, label: 'Statement credit on this card' }
        ]}
        onChange={setTo}
      />
    </Screen>
  );
}
