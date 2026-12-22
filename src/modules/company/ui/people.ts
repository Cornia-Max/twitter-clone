import { useEmployees } from '@/world/company';
import { getActor } from '@/world/actors';

/** The team, which the world keeps for the company the player acts for. */
export function useActors(theirs: boolean): { id: string; name: string; title: string }[] {
  const team = useEmployees();
  if (!theirs) return [];
  return team.map(({ id, actorId, title }) => ({ id, name: getActor(actorId)?.name ?? 'Somebody', title }));
}
