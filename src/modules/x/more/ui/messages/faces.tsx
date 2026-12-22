import { AvatarImage } from '../../../ui';
import type { StoredAccount } from '../../../engine';

/** One face, or two overlapping ones for a group. */
export function Faces({ people, size = 40 }: { people: StoredAccount[]; size?: number }): React.JSX.Element {
  if (people.length < 2) return <AvatarImage account={people[0]} size={size} />;
  const small = Math.round(size * 0.66);
  return (
    <span className='relative block shrink-0' style={{ width: size, height: size }}>
      <span className='absolute top-0 right-0'>
        <AvatarImage account={people[1]} size={small} />
      </span>
      <span className='absolute bottom-0 left-0 rounded-full ring-2 ring-(--x-bg)'>
        <AvatarImage account={people[0]} size={small} />
      </span>
    </span>
  );
}
