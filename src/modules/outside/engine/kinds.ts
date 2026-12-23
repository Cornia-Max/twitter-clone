import type { PlaceKind } from '@/contracts/outside';

/** What OpenStreetMap calls a thing, in the words of a map app, and what kind of room is behind the door. */
export interface Category {
  kind: PlaceKind;
  label: string;
  /** Icon and colour group on the map. */
  group: Group;
  hours: HoursRule;
  /** Nobody goes in there to be with people (parking, toilets). */
  enter: boolean;
}

export type Group =
  | 'food'
  | 'coffee'
  | 'bar'
  | 'shop'
  | 'park'
  | 'culture'
  | 'hotel'
  | 'health'
  | 'money'
  | 'civic'
  | 'school'
  | 'transit'
  | 'plane'
  | 'worship'
  | 'work'
  | 'sport'
  | 'other';

export type HoursRule =
  | 'always'
  | 'coffee'
  | 'restaurant'
  | 'bar'
  | 'shop'
  | 'grocery'
  | 'office'
  | 'bank'
  | 'court'
  | 'culture'
  | 'evening'
  | 'transit'
  | 'daylight'
  | 'gym';

const c = (
  kind: PlaceKind,
  label: string,
  group: Group,
  hours: HoursRule,
  enter = true
): Omit<Category, 'enter'> & { enter: boolean } => ({ kind, label, group, hours, enter });

/** By the exact OpenStreetMap value first, then by the class of the vector tiles. */
const KNOWN: Record<string, Category> = {
  cafe: c('cafe', 'Coffee shop', 'coffee', 'coffee'),
  coffee: c('cafe', 'Coffee shop', 'coffee', 'coffee'),
  bakery: c('cafe', 'Bakery', 'coffee', 'coffee'),
  ice_cream: c('cafe', 'Ice cream shop', 'coffee', 'shop'),
  confectionery: c('shop', 'Candy store', 'shop', 'shop'),
  restaurant: c('restaurant', 'Restaurant', 'food', 'restaurant'),
  fast_food: c('restaurant', 'Fast food restaurant', 'food', 'restaurant'),
  food_court: c('restaurant', 'Food court', 'food', 'shop'),
  biergarten: c('restaurant', 'Beer garden', 'bar', 'bar'),
  bar: c('restaurant', 'Bar', 'bar', 'bar'),
  pub: c('restaurant', 'Pub', 'bar', 'bar'),
  beer: c('restaurant', 'Bar', 'bar', 'bar'),
  nightclub: c('venue', 'Night club', 'bar', 'evening'),
  bank: c('bank', 'Bank', 'money', 'bank'),
  bureau_de_change: c('bank', 'Currency exchange', 'money', 'shop'),
  atm: c('street', 'ATM', 'money', 'always', false),
  courthouse: c('court', 'Courthouse', 'civic', 'court'),
  notary: c('notary', 'Notary public', 'work', 'office'),
  lawyer: c('notary', 'Law firm', 'work', 'office'),
  townhall: c('government', 'City or town hall', 'civic', 'office'),
  town_hall: c('government', 'City or town hall', 'civic', 'office'),
  government: c('government', 'Government office', 'civic', 'office'),
  embassy: c('government', 'Embassy', 'civic', 'office'),
  police: c('government', 'Police station', 'civic', 'always'),
  prison: c('government', 'Prison', 'civic', 'always'),
  police_cell: c('government', 'Police cell', 'civic', 'always'),
  fire_station: c('government', 'Fire station', 'civic', 'always'),
  post_office: c('shop', 'Post office', 'civic', 'office'),
  post: c('shop', 'Post office', 'civic', 'office'),
  library: c('venue', 'Library', 'culture', 'culture'),
  community_centre: c('venue', 'Community center', 'civic', 'shop'),
  conference_centre: c('venue', 'Conference center', 'culture', 'office'),
  events_venue: c('venue', 'Event venue', 'culture', 'evening'),
  cinema: c('venue', 'Movie theater', 'culture', 'evening'),
  theatre: c('venue', 'Theater', 'culture', 'evening'),
  arts_centre: c('venue', 'Arts center', 'culture', 'culture'),
  museum: c('venue', 'Museum', 'culture', 'culture'),
  gallery: c('venue', 'Art gallery', 'culture', 'culture'),
  art_gallery: c('venue', 'Art gallery', 'culture', 'culture'),
  music: c('venue', 'Live music venue', 'culture', 'evening'),
  attraction: c('street', 'Tourist attraction', 'culture', 'always'),
  monument: c('street', 'Monument', 'culture', 'always'),
  viewpoint: c('street', 'Scenic spot', 'park', 'always'),
  artwork: c('street', 'Artwork', 'culture', 'always'),
  zoo: c('street', 'Zoo', 'park', 'culture'),
  aquarium: c('venue', 'Aquarium', 'culture', 'culture'),
  park: c('street', 'Park', 'park', 'daylight'),
  garden: c('street', 'Garden', 'park', 'daylight'),
  playground: c('street', 'Playground', 'park', 'daylight'),
  dog_park: c('street', 'Dog park', 'park', 'daylight'),
  picnic_site: c('street', 'Picnic ground', 'park', 'daylight'),
  marketplace: c('street', 'Market', 'shop', 'shop'),
  hotel: c('hotel', 'Hotel', 'hotel', 'always'),
  hostel: c('hotel', 'Hostel', 'hotel', 'always'),
  motel: c('hotel', 'Motel', 'hotel', 'always'),
  guest_house: c('hotel', 'Guest house', 'hotel', 'always'),
  lodging: c('hotel', 'Hotel', 'hotel', 'always'),
  hospital: c('other', 'Hospital', 'health', 'always'),
  clinic: c('office', 'Medical clinic', 'health', 'office'),
  doctors: c('office', 'Doctor', 'health', 'office'),
  dentist: c('office', 'Dentist', 'health', 'office'),
  veterinary: c('office', 'Veterinarian', 'health', 'office'),
  pharmacy: c('shop', 'Pharmacy', 'health', 'shop'),
  school: c('office', 'School', 'school', 'office'),
  kindergarten: c('office', 'Preschool', 'school', 'office', false),
  university: c('venue', 'University', 'school', 'office'),
  college: c('venue', 'College', 'school', 'office'),
  place_of_worship: c('venue', 'Place of worship', 'worship', 'daylight'),
  supermarket: c('shop', 'Supermarket', 'shop', 'grocery'),
  grocery: c('shop', 'Grocery store', 'shop', 'grocery'),
  convenience: c('shop', 'Convenience store', 'shop', 'grocery'),
  alcohol: c('shop', 'Liquor store', 'shop', 'grocery'),
  alcohol_shop: c('shop', 'Liquor store', 'shop', 'grocery'),
  department_store: c('shop', 'Department store', 'shop', 'shop'),
  mall: c('shop', 'Shopping mall', 'shop', 'shop'),
  electronics: c('shop', 'Electronics store', 'shop', 'shop'),
  computer: c('shop', 'Computer store', 'shop', 'shop'),
  mobile_phone: c('shop', 'Cell phone store', 'shop', 'shop'),
  books: c('shop', 'Book store', 'shop', 'shop'),
  clothes: c('shop', 'Clothing store', 'shop', 'shop'),
  clothing_store: c('shop', 'Clothing store', 'shop', 'shop'),
  shoes: c('shop', 'Shoe store', 'shop', 'shop'),
  hairdresser: c('shop', 'Hair salon', 'shop', 'shop'),
  beauty: c('shop', 'Beauty salon', 'shop', 'shop'),
  furniture: c('shop', 'Furniture store', 'shop', 'shop'),
  hardware: c('shop', 'Hardware store', 'shop', 'shop'),
  bicycle: c('shop', 'Bicycle shop', 'shop', 'shop'),
  car: c('shop', 'Car dealer', 'shop', 'shop'),
  car_repair: c('shop', 'Auto repair shop', 'shop', 'shop'),
  fuel: c('shop', 'Gas station', 'shop', 'always'),
  laundry: c('shop', 'Laundromat', 'shop', 'shop'),
  shop: c('shop', 'Store', 'shop', 'shop'),
  office: c('office', 'Office', 'work', 'office'),
  company: c('office', 'Corporate office', 'work', 'office'),
  coworking: c('office', 'Coworking space', 'work', 'office'),
  coworking_space: c('office', 'Coworking space', 'work', 'office'),
  it: c('office', 'Software company', 'work', 'office'),
  data_center: c('datacenter', 'Data center', 'work', 'always'),
  gym: c('venue', 'Gym', 'sport', 'gym'),
  fitness_centre: c('venue', 'Gym', 'sport', 'gym'),
  sports_centre: c('venue', 'Sports complex', 'sport', 'gym'),
  swimming_pool: c('venue', 'Swimming pool', 'sport', 'gym'),
  stadium: c('venue', 'Stadium', 'sport', 'evening'),
  pitch: c('street', 'Athletic field', 'sport', 'daylight'),
  golf: c('street', 'Golf course', 'sport', 'daylight'),
  aerodrome: c('airport', 'Airport', 'plane', 'always'),
  airport: c('airport', 'Airport', 'plane', 'always'),
  station: c('other', 'Train station', 'transit', 'transit'),
  railway: c('other', 'Train station', 'transit', 'transit'),
  halt: c('other', 'Train station', 'transit', 'transit'),
  subway: c('other', 'Subway station', 'transit', 'transit'),
  subway_entrance: c('other', 'Subway station', 'transit', 'transit'),
  tram_stop: c('street', 'Tram stop', 'transit', 'always'),
  bus_stop: c('street', 'Bus stop', 'transit', 'always'),
  bus_station: c('other', 'Bus station', 'transit', 'transit'),
  bus: c('street', 'Bus stop', 'transit', 'always'),
  ferry_terminal: c('other', 'Ferry terminal', 'transit', 'transit'),
  home: c('home', 'Home', 'other', 'always')
};

const NOT_A_PLACE = new Set(
  `parking parking_entrance parking_space bicycle_parking motorcycle_parking toilets bench waste_basket drinking_water
   gate bollard lift_gate cycle_barrier stile block sally_port entrance toll_booth recycling telephone post_box
   shelter grave_yard cemetery information vending_machine charging_station bicycle_rental car_sharing taxi
   swing_gate traffic_signals crossing`.split(/\s+/)
);

/** Null for street furniture and everything else one does not visit. */
export function categoryOf(...values: (string | undefined)[]): Category | null {
  const keys = values.flatMap((value) => (value ? [value.toLowerCase()] : []));
  if (!keys.length || keys.some((key) => NOT_A_PLACE.has(key))) return null;
  for (const key of keys) if (Object.hasOwn(KNOWN, key)) return KNOWN[key];
  const words = keys[0].replaceAll('_', ' ');
  return c('shop', words[0].toUpperCase() + words.slice(1), 'shop', 'shop');
}

const DEFAULT_HOURS: Record<PlaceKind, HoursRule> = {
  home: 'always',
  office: 'office',
  datacenter: 'always',
  bank: 'bank',
  court: 'court',
  notary: 'office',
  government: 'office',
  cafe: 'coffee',
  restaurant: 'restaurant',
  venue: 'culture',
  shop: 'shop',
  airport: 'always',
  hotel: 'always',
  street: 'always',
  other: 'always'
};

export const hoursRuleOf = (place: { kind: PlaceKind; category?: string }): HoursRule =>
  Object.values(KNOWN).find(({ label, kind }) => label === place.category && kind === place.kind)?.hours ??
  DEFAULT_HOURS[place.kind];

export const groupOf = (place: { kind: PlaceKind; category?: string }): Group =>
  Object.values(KNOWN).find(({ label, kind }) => label === place.category && kind === place.kind)?.group ??
  // Nobody knows what it is: that is no hospital, although a hospital is of the same kind.
  (place.kind === 'other'
    ? undefined
    : Object.values(KNOWN).find(({ kind }) => kind === place.kind)?.group) ??
  'other';

export const KIND_LABEL: Record<PlaceKind, string> = {
  home: 'Home',
  office: 'Office',
  datacenter: 'Data center',
  bank: 'Bank',
  court: 'Courthouse',
  notary: 'Notary public',
  government: 'Government office',
  cafe: 'Coffee shop',
  restaurant: 'Restaurant',
  venue: 'Event venue',
  shop: 'Store',
  airport: 'Airport',
  hotel: 'Hotel',
  street: 'Outdoors',
  other: 'Place'
};
