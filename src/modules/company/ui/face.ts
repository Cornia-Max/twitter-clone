import { tryService } from '@/kernel/services';
import { groundFor } from '../engine/colour';
import type { Company } from '@/contracts/company';
import type { Logo } from '../engine/state';
import type { Face } from './paper';

const handleOf = ({ id }: Company): string | undefined => {
  const account = tryService('social')?.companyAccount(id);
  return account && `@${account.handle}`;
};

export const faceOf = (company: Company, logo: Logo | undefined): Face => ({
  contact: company.domain ?? handleOf(company),
  name: company.name,
  legalName: company.legalName,
  // Whoever gave the company another logo elsewhere sees that one here too.
  logo: logo && (!company.logoUrl || company.logoUrl === logo.url) ? logo : null,
  src: company.logoUrl,
  colour: logo?.colour ?? groundFor(company.name),
  what: company.description
});
