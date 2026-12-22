export const STATES: [string, string][] =
  'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'
    .split('|')
    .map((row) => [row.slice(0, 2), row.slice(3)]);
export const stateCode = (region: string): string =>
  STATES.find(([code, name]) => name === region || code === region)?.[0] ?? 'CA';

export const INDUSTRIES = [
  'Software as a service',
  'Artificial intelligence',
  'Mobile apps',
  'Developer tools and hosting',
  'Digital goods and media',
  'Online courses and education',
  'Consulting and professional services',
  'Design and marketing agency',
  'E-commerce: clothing and accessories',
  'E-commerce: electronics',
  'E-commerce: other goods',
  'Games',
  'Health and fitness',
  'Food and drink',
  'Travel and events',
  'Membership organization',
  'Non-profit',
  'Other'
];
