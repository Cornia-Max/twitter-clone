import { tryService } from '@/kernel/services';
import { currentCompany } from '@/world/company';
import { homeOf } from './cast';

/** Where the player can be found in person and by post. */
export function homeAddress(): string[] {
  const { city, region, country, countryCode } = homeOf();
  const here = tryService('outside')?.whereabouts().place;
  const street = here?.kind === 'home' ? here.address : currentCompany()?.address?.split(',')[0];
  return [street, countryCode === 'US' ? `${city}, ${region}` : `${city}, ${country}`].filter(
    (line): line is string => !!line
  );
}
