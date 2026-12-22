/* Which clock hangs on somebody's wall, from the place they say they live in: "Austin, TX", "Kingston, Jamaica". */

const PLACES: [RegExp, string][] = [
  // Cities first: they are more precise than the country behind them.
  [
    /vancouver|\bsf\b|bay area|san francisco|los angeles|san diego|seattle|portland|las vegas/i,
    'America/Los_Angeles'
  ],
  [/calgary|edmonton|denver|boulder|salt lake/i, 'America/Denver'],
  [/phoenix|tucson/i, 'America/Phoenix'],
  [/austin|houston|dallas|chicago|minneapolis|nashville|new orleans|winnipeg/i, 'America/Chicago'],
  [
    /brooklyn|new york|toronto|montreal|ottawa|atlanta|boston|miami|orlando|tampa|raleigh|detroit|philadelphia|washington/i,
    'America/New_York'
  ],
  [/honolulu/i, 'Pacific/Honolulu'],
  [/perth/i, 'Australia/Perth'],
  [/brisbane/i, 'Australia/Brisbane'],
  // Countries. "Georgia" is left to the state.
  [/jamaica/i, 'America/Jamaica'],
  [/trinidad|tobago/i, 'America/Port_of_Spain'],
  [/barbados/i, 'America/Barbados'],
  [/dominican/i, 'America/Santo_Domingo'],
  [
    /puerto rico|grenada|antigua|saint lucia|st\.? lucia|saint vincent|st\.? kitts|dominica\b|virgin islands/i,
    'America/Puerto_Rico'
  ],
  [/bahamas/i, 'America/Nassau'],
  [/cayman/i, 'America/Cayman'],
  [/haiti/i, 'America/Port-au-Prince'],
  [/\bcuba\b|havana/i, 'America/Havana'],
  [/guyana/i, 'America/Guyana'],
  [/mexico/i, 'America/Mexico_City'],
  [/costa rica|guatemala|honduras|el salvador|nicaragua|belize/i, 'America/Costa_Rica'],
  [/panama/i, 'America/Panama'],
  [/colombia|bogot|medell/i, 'America/Bogota'],
  [/ecuador|peru\b|\blima\b/i, 'America/Lima'],
  [/venezuela|bolivia/i, 'America/Caracas'],
  [/chile|santiago/i, 'America/Santiago'],
  [/argentina|buenos aires|uruguay/i, 'America/Argentina/Buenos_Aires'],
  [/brazil|s[ãa]o paulo|rio de janeiro/i, 'America/Sao_Paulo'],
  [/united kingdom|england|scotland|wales|\buk\b|london|manchester|leeds|edinburgh/i, 'Europe/London'],
  [/ireland|dublin/i, 'Europe/Dublin'],
  [/portugal|lisbon|porto\b/i, 'Europe/Lisbon'],
  [/iceland/i, 'Atlantic/Reykjavik'],
  [/ukrain|kyiv/i, 'Europe/Kyiv'],
  [/finland|helsinki|estonia|latvia|lithuania/i, 'Europe/Helsinki'],
  [/greece|athens|bulgaria|romania|bucharest/i, 'Europe/Athens'],
  [/turkey|t[üu]rkiye|istanbul|ankara/i, 'Europe/Istanbul'],
  [/russia|moscow/i, 'Europe/Moscow'],
  [
    /germany|berlin|munich|hamburg|france|paris|spain|madrid|barcelona|italy|milan|rome|poland|warsaw|krak|sweden|stockholm|norway|oslo|denmark|copenhagen|netherlands|amsterdam|belgium|brussels|austria|vienna|switzerland|zurich|czech|prague|hungary|budapest|serbia|croatia|slovak|sloven|bosnia|albania/i,
    'Europe/Berlin'
  ],
  [/morocco|casablanca/i, 'Africa/Casablanca'],
  [/ghana|accra|senegal|ivory coast/i, 'Africa/Accra'],
  [/nigeria|lagos|abuja|cameroon|tunisia|algeria/i, 'Africa/Lagos'],
  [/egypt|cairo/i, 'Africa/Cairo'],
  [/south africa|cape town|johannesburg|zimbabwe|zambia|botswana/i, 'Africa/Johannesburg'],
  [/kenya|nairobi|ethiopia|uganda|tanzania/i, 'Africa/Nairobi'],
  [/israel|tel aviv/i, 'Asia/Jerusalem'],
  [/saudi|riyadh|qatar|kuwait|bahrain|iraq/i, 'Asia/Riyadh'],
  [/emirates|dubai|abu dhabi|\buae\b|oman/i, 'Asia/Dubai'],
  [/iran|tehran/i, 'Asia/Tehran'],
  [/pakistan|karachi|lahore/i, 'Asia/Karachi'],
  [/india\b|bengaluru|bangalore|pune|mumbai|delhi|hyderabad|chennai|kolkata/i, 'Asia/Kolkata'],
  [/sri lanka/i, 'Asia/Colombo'],
  [/nepal/i, 'Asia/Kathmandu'],
  [/bangladesh|dhaka/i, 'Asia/Dhaka'],
  [/indonesia|jakarta|vietnam|hanoi|ho chi minh|thailand|bangkok/i, 'Asia/Bangkok'],
  [/philippines|manila|cebu/i, 'Asia/Manila'],
  [/singapore|malaysia|kuala lumpur/i, 'Asia/Singapore'],
  [/china|shanghai|beijing|shenzhen|hong kong|taiwan|taipei/i, 'Asia/Shanghai'],
  [/korea|seoul/i, 'Asia/Seoul'],
  [/japan|tokyo|osaka/i, 'Asia/Tokyo'],
  [/new zealand|auckland|wellington/i, 'Pacific/Auckland'],
  [/australia|sydney|melbourne/i, 'Australia/Sydney'],
  [/, (ca|wa|or|nv)\b/i, 'America/Los_Angeles'],
  [/, (co|ut|nm|mt|wy|id)\b/i, 'America/Denver'],
  [/, az\b/i, 'America/Phoenix'],
  [/, (tx|il|mn|wi|mo|la|ok|ks|ne|ia|tn|al|ar|ms|sd|nd)\b/i, 'America/Chicago'],
  [/, (ny|ga|fl|nc|sc|ma|nj|pa|oh|mi|va|md|dc|ct|in|ky|me|nh|vt|ri|de|wv)\b/i, 'America/New_York']
];

export const zoneOfPlace = (place: string | undefined): string | undefined =>
  place ? PLACES.find(([pattern]) => pattern.test(place))?.[1] : undefined;
