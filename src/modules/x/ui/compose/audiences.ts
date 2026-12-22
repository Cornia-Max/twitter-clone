import type { IconName } from '../core/icons';
import type { Audience } from './model';

/** Who may answer a post, as X words it. */
export const AUDIENCES: Record<Audience, { icon: IconName; label: string; note: string }> = {
  everyone: { icon: 'globe', label: 'Everyone', note: 'Everyone can reply' },
  following: { icon: 'userPlus', label: 'Accounts you follow', note: 'Accounts you follow can reply' },
  verified: { icon: 'premium', label: 'Verified accounts', note: 'Only Verified accounts can reply' },
  mentioned: { icon: 'at', label: 'Only accounts you mention', note: 'Only accounts you mention can reply' }
};
