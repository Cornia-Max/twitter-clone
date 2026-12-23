/* Round map icons, drawn when the map first asks for them. Glyphs are from Lucide (ISC). */

const GLYPHS = {
  food: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7',
  coffee:
    'M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2',
  bar: 'M8 22h8M7 10h10M12 15v7M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5',
  shop: 'M16 10a4 4 0 0 1-8 0M3.103 6.034h17.794M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z',
  grocery:
    'M2.05 2.05m0 0 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25M16 20a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 20a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  park: 'M17 14m0 0 3 3.3a1 1 0 0 1-.7 1.7H4.7a1 1 0 0 1-.7-1.7L7 14h-.3a1 1 0 0 1-.7-1.7L9 9h-.2A1 1 0 0 1 8 7.3L12 3l4 4.3a1 1 0 0 1-.8 1.7H15l3 3.3a1 1 0 0 1-.7 1.7zM12 22v-3',
  culture:
    'M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8zM13 6.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0-1 0M17 10.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0-1 0M6 12.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0-1 0M8 7.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0-1 0',
  ticket:
    'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
  hotel: 'M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9',
  health:
    'M4 9a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h4a1 1 0 0 1 1 1v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-4a1 1 0 0 1 1-1h4a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-4a1 1 0 0 1-1-1V4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4a1 1 0 0 1-1 1z',
  money: 'M2 6h20v12h-20zM10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 12h.01M18 12h.01',
  civic:
    'M10 18v-7M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949zM14 18v-7M18 18v-7M3 22h18M6 18v-7',
  school:
    'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5',
  train:
    'M8 3.1V7a4 4 0 0 0 8 0V3.1M9 15m0 0-1-1M15 15m0 0 1-1M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5ZM8 19m0 0-2 3M16 19m0 0 2 3',
  bus: 'M4 6 2 7M10 6h4M22 7m0 0-2-1M4 3h16v16h-16zM4 11h16M8 15h.01M16 15h.01M6 19v2M18 21v-2',
  plane:
    'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2',
  worship:
    'M10 9h4M12 7v5M14 21v-3a2 2 0 0 0-4 0v3M18 9m0 0 3.52 2.147a1 1 0 0 1 .48.854V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6.999a1 1 0 0 1 .48-.854L6 9M6 21V7a1 1 0 0 1 .376-.782l5-3.999a1 1 0 0 1 1.249.001l5 4A1 1 0 0 1 18 7v14',
  work: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M2 6h20v14h-20z',
  sport:
    'M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829zM2.5 21.5m0 0 1.4-1.4M20.1 3.9m0 0 1.4-1.4M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829zM9.6 14.4m0 0 4.8-4.8',
  other:
    'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M9 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  home: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  siren:
    'M7 18v-6a5 5 0 1 1 10 0v6M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2zM21 12h1M18.5 4.5 18 5M2 12h1M12 2v1M4.929 4.929m0 0 .707 .707M12 12v6',
  flame:
    'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153 .433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  court:
    'M12 3v18M19 8m0 0 3 8a5 5 0 0 1-6 0zV7M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1M5 8m0 0 3 8a5 5 0 0 1-6 0zV7M7 21h10',
  warning: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01'
};
type Glyph = keyof typeof GLYPHS;

interface Look {
  glyph: Glyph;
  colour: string;
  /** Label colours on the light and the dark map. */
  ink: [string, string];
}

const FOOD: [string, string] = ['#c2570c', '#ffab70'];
const SHOP: [string, string] = ['#1a67b8', '#8ab8f8'];
const GREEN: [string, string] = ['#188054', '#81c995'];
const PURPLE: [string, string] = ['#8430ce', '#d7aefb'];
const PINK: [string, string] = ['#c5226b', '#ff9ec7'];
const RED: [string, string] = ['#c5221f', '#f6aea9'];
const SLATE: [string, string] = ['#56657a', '#b7c4d4'];
const BLUE: [string, string] = ['#2a62c9', '#9bbcf7'];

const LOOKS = {
  police: { glyph: 'siren', colour: '#1f4fd1', ink: BLUE },
  fire: { glyph: 'flame', colour: '#d93025', ink: RED },
  ambulance: { glyph: 'health', colour: '#d93025', ink: RED },
  food: { glyph: 'food', colour: '#f28b22', ink: FOOD },
  coffee: { glyph: 'coffee', colour: '#f28b22', ink: FOOD },
  bar: { glyph: 'bar', colour: '#f28b22', ink: FOOD },
  shop: { glyph: 'shop', colour: '#4a90f0', ink: SHOP },
  grocery: { glyph: 'grocery', colour: '#4a90f0', ink: SHOP },
  park: { glyph: 'park', colour: '#24a269', ink: GREEN },
  sport: { glyph: 'sport', colour: '#24a269', ink: GREEN },
  culture: { glyph: 'culture', colour: '#a66cf0', ink: PURPLE },
  ticket: { glyph: 'ticket', colour: '#a66cf0', ink: PURPLE },
  hotel: { glyph: 'hotel', colour: '#ec5f9d', ink: PINK },
  health: { glyph: 'health', colour: '#ea4a43', ink: RED },
  money: { glyph: 'money', colour: '#6f86a5', ink: SLATE },
  civic: { glyph: 'civic', colour: '#7488a3', ink: SLATE },
  court: { glyph: 'court', colour: '#7488a3', ink: SLATE },
  school: { glyph: 'school', colour: '#7488a3', ink: SLATE },
  worship: { glyph: 'worship', colour: '#7488a3', ink: SLATE },
  work: { glyph: 'work', colour: '#7488a3', ink: SLATE },
  train: { glyph: 'train', colour: '#3f74e0', ink: BLUE },
  bus: { glyph: 'bus', colour: '#3f74e0', ink: BLUE },
  plane: { glyph: 'plane', colour: '#5a7fc4', ink: BLUE },
  hazard: { glyph: 'warning', colour: '#e8710a', ink: FOOD },
  home: { glyph: 'home', colour: '#007b8b', ink: ['#00646f', '#7fd6e3'] },
  other: { glyph: 'other', colour: '#7488a3', ink: SLATE }
} satisfies Record<string, Look>;
export type IconName = keyof typeof LOOKS;

/** Classes of the vector tiles (OpenMapTiles) that get something other than the plain shop or marker icon. */
export const ICON_OF_CLASS: Partial<Record<IconName, string[]>> = {
  food: ['restaurant', 'fast_food', 'food_court', 'biergarten'],
  coffee: ['cafe', 'bakery', 'ice_cream'],
  bar: ['bar', 'beer', 'pub', 'nightclub'],
  shop: [
    'shop',
    'clothing_store',
    'alcohol_shop',
    'hairdresser',
    'laundry',
    'car',
    'fuel',
    'books',
    'music',
    'furniture',
    'bicycle',
    'mall',
    'department_store'
  ],
  grocery: ['grocery', 'supermarket', 'convenience'],
  park: ['park', 'garden', 'playground', 'zoo', 'campsite', 'dog_park', 'picnic_site', 'golf'],
  sport: ['stadium', 'sports_centre', 'swimming', 'swimming_pool', 'pitch', 'fitness_centre'],
  culture: ['museum', 'art_gallery', 'attraction', 'monument', 'castle', 'aquarium'],
  ticket: ['cinema', 'theatre', 'music_venue'],
  hotel: ['lodging', 'hotel'],
  health: ['hospital', 'pharmacy', 'doctors', 'dentist', 'clinic', 'veterinary'],
  money: ['bank', 'atm'],
  civic: [
    'town_hall',
    'townhall',
    'embassy',
    'police',
    'fire_station',
    'post',
    'library',
    'community_centre'
  ],
  court: ['courthouse'],
  school: ['school', 'college', 'university', 'kindergarten'],
  worship: ['place_of_worship'],
  work: ['office'],
  train: ['railway'],
  bus: ['bus', 'harbor', 'ferry_terminal'],
  plane: ['airport', 'aerodrome']
};

export const iconInk = (name: IconName, dark: boolean): string => LOOKS[name].ink[dark ? 1 : 0];
export const iconColour = (name: IconName): string => LOOKS[name].colour;
export const iconPath = (name: IconName): string => GLYPHS[LOOKS[name].glyph];

/** A coloured disc with a white glyph, crisp at twice the size. Null for names this file does not know. */
export function drawIcon(id: string, ratio = 2): ImageData | null {
  const name = id.replace('place:', '') as IconName;
  if (!id.startsWith('place:') || !Object.hasOwn(LOOKS, name)) return null;
  const size = 24 * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.scale(ratio, ratio);
  context.shadowColor = 'rgba(0,0,0,.35)';
  context.shadowBlur = 1.5 * ratio;
  context.shadowOffsetY = 0.5 * ratio;
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.arc(12, 12, 10, 0, 7);
  context.fill();
  context.shadowColor = 'transparent';
  context.fillStyle = iconColour(name);
  context.beginPath();
  context.arc(12, 12, 9, 0, 7);
  context.fill();
  context.translate(6, 6);
  context.scale(0.5, 0.5);
  context.strokeStyle = '#ffffff';
  context.lineWidth = 2.7;
  context.lineCap = context.lineJoin = 'round';
  context.stroke(new Path2D(iconPath(name)));
  return context.getImageData(0, 0, size, size);
}

export const isIconName = (name: string): name is IconName => Object.hasOwn(LOOKS, name);
