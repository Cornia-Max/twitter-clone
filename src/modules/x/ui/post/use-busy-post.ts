import { useEffect, useState } from 'react';
import { session } from '../../engine';
import type { Id } from '@/contracts/common';

/** True when a post that is not here could not be fetched, or still has not come after a while. */
export function useBusyPost(id: Id, here: boolean): boolean {
  const failed = session.use((s) => !!s.trouble[`post:${id}`]);
  const [late, setLate] = useState<Id>();
  useEffect(() => {
    if (here) return;
    const timer = setTimeout(() => setLate(id), 9000);
    return () => clearTimeout(timer);
  }, [id, here]);
  return !here && (failed || late === id);
}
