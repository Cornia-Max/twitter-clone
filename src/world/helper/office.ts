import { roleIn } from '@/world/inname';
import { playerName } from '@/world/player';
import type { Id } from '@/contracts/common';

const DENIES = [
  /\b(?:not|n.t|never|no longer|nothing|nobody)\b[^.!?\n]{0,70}\b(?:officer role|(?:an|any) officer|holds? (?:an? |any |the |that |this )?(?:office|role|position|title)|(?:have|has) (?:any |the )?(?:authority|say)\b|authori[sz]ed to (?:speak|sign|decide|act))\b/i,
  /\b(?:holds? no (?:office|role|position|title)|(?:have|has) no (?:officer role|authority|say))\b/i,
  /\b(?:(?:am|is|are) not|isn.t|aren.t) (?:the|our|its|a|an) (?:ceo|chief executive|head|boss|officer)\b/i,
  /\b(?:decision|call|matter|question|one) for (?:the|our) (?:ceo|chief executive)\b/i,
  /\b(?:ask|check with|talk to|wait for|approval (?:of|from)|sign-?off from) (?:the|our) (?:ceo|chief executive)\b/i
];
/** Haiku remembers who leads a real company and doubts the player who leads it here. Whatever says so is thrown away. */
export function deniesOffice({ companyId }: { companyId?: Id }, text: string): boolean {
  const role = roleIn(companyId);
  if (!role) return false;
  const silent =
    /\b(?:cannot|can.?t|not able to|not allowed to|not in a position to) (?:speak|sign|decide|act|commit)\b[^.!?\n]{0,30}\b(?:on behalf|for (.{0,40}))/i.exec(
      text
    );
  return (
    DENIES.some((one) => one.test(text)) ||
    (!!silent &&
      (!silent[1] || /^(?:the company|them|it)\b/i.test(silent[1]) || silent[1].startsWith(role.name)))
  );
}
export const officeLine = ({ companyId }: { companyId?: Id }): string | undefined => {
  const role = roleIn(companyId);
  return role
    ? `<mistake>\nYour last try said that ${playerName()} holds no office there or may not decide. They are the ${role.title} of ${role.name} in this world. Write it again as the one who decides.\n</mistake>`
    : undefined;
};
