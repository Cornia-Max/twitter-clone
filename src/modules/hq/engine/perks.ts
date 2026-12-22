import { clock } from '@/kernel/clock';
import { noteAbout } from '@/world/actors';
import { enact } from '@/world/deeds';
import { currentCompany } from '@/world/company';
import { playerName } from '@/world/player';
import { companyActorId } from './talk';
import { edit, getFirm, logged, nameOf, runs } from './state';
import type { Id } from '@/contracts/common';

/** The owner takes something up: the company really does it, with whatever it can do in this world. */
export async function takePerk(firmId: Id, perkId: Id): Promise<void> {
  const firm = getFirm(firmId);
  const perk = firm?.perks.find(({ id }) => id === perkId);
  if (!firm || !perk || perk.takenAt || !runs(firmId)) return;
  const own = currentCompany();
  const outcome = await enact(
    companyActorId(firm),
    `Gives its owner ${playerName()}${own && own.id !== firm.id ? ` and their company ${own.name}` : ''} this: ${perk.title}. ${perk.detail}`,
    {
      because: `${playerName()} owns the company. ${nameOf(perk.by)} offered it, and they took it up.`,
      lane: 'live'
    }
  );
  if (!getFirm(firmId) || !runs(firmId)) return;
  edit(firmId, (f) => {
    const p = f.perks.find(({ id }) => id === perkId);
    if (p)
      Object.assign(p, {
        takenAt: clock.now(),
        outcome: outcome?.text ?? 'Agreed. Nothing visible came of it yet.'
      });
  });
  logged(firmId, playerName(), `Took up: ${perk.title}`);
  noteAbout(perk.by, `The owner took up what I offered: ${perk.title}.`, 3);
}
