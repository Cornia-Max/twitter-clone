/** The well-known addresses of an organisation. Whoever runs it is in all of them. */
export interface Group {
  box: string;
  /** Under this label its mail stands in the mailbox. */
  label: string;
  colour: string;
}

const GROUPS: Group[] = [
  { box: 'press', label: 'Press', colour: '#c5221f' },
  { box: 'partnerships', label: 'Partnerships', colour: '#188038' },
  { box: 'support', label: 'Support', colour: '#1967d2' },
  { box: 'legal', label: 'Legal', colour: '#8430ce' },
  { box: 'careers', label: 'Careers', colour: '#b06000' }
];

export const groupsOf = (domain: string): (Group & { email: string })[] =>
  GROUPS.map((group) => ({ ...group, email: `${group.box}@${domain}` }));

/** Which of them an address is. */
export function groupAt(address: string): (Group & { email: string }) | undefined {
  const [, domain = ''] = address.toLowerCase().split('@');
  return groupsOf(domain).find(({ email }) => email === address.toLowerCase());
}
