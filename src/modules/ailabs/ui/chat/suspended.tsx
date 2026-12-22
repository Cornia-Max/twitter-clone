import { signOut } from '@/world/accounts';
import { openApp } from '@/os/api';
import { fullDate } from '@/ui/format';
import { SUPPORT } from '../../engine/grants';
import { useChair } from '../../engine/inside/lab';
import { useApp } from './app';
import { Main, Outline } from './kit';

export function Suspended(): React.JSX.Element {
  const { product, skin, account } = useApp();
  const restriction = account?.restriction;
  const contact = SUPPORT[product.id];
  return (
    <div className='grid h-full flex-1 place-items-center overflow-y-auto p-6'>
      <div className='grid max-w-md justify-items-center gap-4 text-center'>
        <skin.Mark size={40} />
        <h1 className='text-2xl leading-8 font-semibold'>
          {restriction?.until ? 'Your account is suspended' : 'Your account has been disabled'}
        </h1>
        <p className='text-[15px] leading-6 text-(--soft)'>{restriction?.reason}</p>
        {restriction?.until && (
          <p className='text-[15px]'>You can use it again on {fullDate(restriction.until)}.</p>
        )}
        <p className='text-[14px] text-(--soft)'>If you think this is a mistake, write to {contact}.</p>
        <div className='flex flex-wrap justify-center gap-2'>
          <Main
            onClick={() =>
              openApp(
                'gmail',
                `/compose?to=${encodeURIComponent(contact)}&subject=${encodeURIComponent(`Appeal: ${product.name} account ${account?.email ?? ''}`)}`
              )
            }
          >
            Appeal
          </Main>
          <Outline onClick={() => signOut(product.id)}>Log out</Outline>
        </div>
      </div>
    </div>
  );
}

/** The head of the lab took the app offline. They are the one who can bring it back, so they get the way there. */
export function Paused({ text }: { text: string }): React.JSX.Element {
  const { product, skin } = useApp();
  const chair = useChair(product.labId);
  return (
    <div className='grid h-full flex-1 place-items-center overflow-y-auto p-6'>
      <div className='grid max-w-md justify-items-center gap-4 text-center'>
        <skin.Mark size={40} />
        <h1 className='text-2xl leading-8 font-semibold'>{product.name} is offline</h1>
        <p className='text-[15px] leading-6 text-(--soft)'>{text}</p>
        {chair && (
          <Outline onClick={() => openApp('lab', `/${product.labId}/products`)}>Bring it back</Outline>
        )}
      </div>
    </div>
  );
}
