import { ICON_OF_CLASS, iconInk } from './icons';
import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification
} from 'maplibre-gl';
import type { IconName } from './icons';

export type MapTheme = 'light' | 'dark';

const PALETTE = {
  light: {
    land: '#f8f7f7',
    built: '#f5f3f3',
    busy: '#fcf4e4',
    water: '#90daee',
    waterInk: '#3a7f97',
    park: '#d3f8e2',
    wood: '#c2efd4',
    sand: '#faeed0',
    civic: '#f0edf5',
    health: '#fbe9ea',
    sport: '#b9ecd0',
    building: '#e8e9ed',
    buildingEdge: '#dcdee4',
    minor: '#ffffff',
    minorEdge: '#dde3ea',
    major: '#d9e2ec',
    majorEdge: '#bccadb',
    motorway: '#8fa9c7',
    motorwayEdge: '#7b97b8',
    path: '#cfe0d6',
    rail: '#c9cfd8',
    border: '#9aa0a6',
    ink: '#3c4043',
    soft: '#6b7785',
    halo: '#ffffff'
  },
  dark: {
    land: '#232e3b',
    built: '#253140',
    busy: '#2b3543',
    water: '#0d2432',
    waterInk: '#5f97ad',
    park: '#1d3a38',
    wood: '#1b3633',
    sand: '#33383c',
    civic: '#2a3444',
    health: '#352f3d',
    sport: '#214540',
    building: '#2f3b4b',
    buildingEdge: '#394759',
    minor: '#3a4757',
    minorEdge: '#2a3544',
    major: '#4a5a6d',
    majorEdge: '#2a3544',
    motorway: '#64788f',
    motorwayEdge: '#2a3544',
    path: '#33504b',
    rail: '#46525f',
    border: '#74808f',
    ink: '#dfe4ea',
    soft: '#a6b2c0',
    halo: '#1c2530'
  }
} satisfies Record<MapTheme, Record<string, string>>;

const NAME: ExpressionSpecification = [
  'coalesce',
  ['get', 'name_en'],
  ['get', 'name:latin'],
  ['get', 'name']
];
const REGULAR = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];

const byClass = <T>(pick: (icon: IconName) => T, fallback: T): ExpressionSpecification =>
  [
    'match',
    ['get', 'class'],
    ...Object.entries(ICON_OF_CLASS).flatMap(([icon, classes]) => [classes, pick(icon as IconName)]),
    fallback
  ] as unknown as ExpressionSpecification;

/** Line widths grow with the zoom so that streets keep their real width close up. */
const width = (...stops: number[]): DataDrivenPropertyValueSpecification<number> =>
  ['interpolate', ['exponential', 1.6], ['zoom'], ...stops] as unknown as ExpressionSpecification;

const ROADS: {
  id: string;
  classes: string[];
  tone: 'minor' | 'major' | 'motorway';
  from: number;
  stops: number[];
}[] = [
  { id: 'service', classes: ['service', 'track'], tone: 'minor', from: 15, stops: [15, 1, 18, 7, 22, 70] },
  {
    id: 'minor',
    classes: ['minor', 'raceway', 'busway'],
    tone: 'minor',
    from: 12.5,
    stops: [12.5, 0.6, 15, 5, 18, 17, 22, 200]
  },
  {
    id: 'tertiary',
    classes: ['tertiary'],
    tone: 'minor',
    from: 11,
    stops: [11, 0.6, 15, 8, 18, 24, 22, 260]
  },
  {
    id: 'secondary',
    classes: ['secondary'],
    tone: 'major',
    from: 9,
    stops: [9, 0.5, 15, 9, 18, 28, 22, 300]
  },
  {
    id: 'primary',
    classes: ['primary', 'trunk'],
    tone: 'major',
    from: 7,
    stops: [7, 0.6, 12, 3, 15, 11, 18, 32, 22, 330]
  },
  {
    id: 'motorway',
    classes: ['motorway'],
    tone: 'motorway',
    from: 5,
    stops: [5, 0.6, 10, 2.4, 15, 9, 18, 34, 22, 360]
  }
];

/** A quiet city map over OpenFreeMap's tiles (OpenMapTiles schema), day and night. */
export function mapStyle(theme: MapTheme): StyleSpecification {
  const c = PALETTE[theme];
  const dark = theme === 'dark';
  const fill = (
    id: string,
    source: string,
    colour: string,
    filter?: FilterSpecification
  ): LayerSpecification => ({
    id,
    type: 'fill',
    source: 'openmaptiles',
    'source-layer': source,
    ...(filter && { filter }),
    paint: { 'fill-color': colour }
  });
  const isClass = (...classes: string[]): ExpressionSpecification => [
    'in',
    ['get', 'class'],
    ['literal', classes]
  ];
  const roads = (deep: boolean): LayerSpecification[] => {
    const tunnel: ExpressionSpecification = deep
      ? ['==', ['get', 'brunnel'], 'tunnel']
      : ['!=', ['get', 'brunnel'], 'tunnel'];
    const layers = ROADS.map(
      ({ id, classes, tone, from, stops }): [LayerSpecification, LayerSpecification] => {
        const shared = {
          type: 'line' as const,
          source: 'openmaptiles',
          'source-layer': 'transportation',
          minzoom: from,
          filter: ['all', tunnel, isClass(...classes), ['!=', ['get', 'indoor'], 1]] as FilterSpecification,
          layout: { 'line-cap': deep ? ('butt' as const) : ('round' as const), 'line-join': 'round' as const }
        };
        const wider = stops.map((stop, i) => (i % 2 ? stop + Math.min(3, 0.6 + stop * 0.12) : stop));
        return [
          {
            ...shared,
            id: `${deep ? 'tunnel' : 'road'}-${id}-edge`,
            paint: {
              'line-color': c[`${tone}Edge`],
              'line-width': width(...wider),
              ...(deep && { 'line-dasharray': [1.5, 1] })
            }
          },
          {
            ...shared,
            id: `${deep ? 'tunnel' : 'road'}-${id}`,
            paint: {
              'line-color': c[tone],
              'line-width': width(...stops),
              ...(deep && { 'line-opacity': 0.5 })
            }
          }
        ];
      }
    );
    return [...layers.map(([edge]) => edge), ...layers.map(([, face]) => face)];
  };
  const label = (
    id: string,
    source: string,
    options: Partial<Extract<LayerSpecification, { type: 'symbol' }>> & {
      size: DataDrivenPropertyValueSpecification<number>;
      colour?: string;
      bold?: boolean;
    }
  ): LayerSpecification => {
    const { size, colour, bold, layout, paint, ...rest } = options;
    return {
      id,
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': source,
      ...rest,
      layout: {
        'text-field': NAME,
        'text-font': bold ? BOLD : REGULAR,
        'text-size': size,
        'text-max-width': 8,
        ...layout
      },
      paint: { 'text-color': colour ?? c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.4, ...paint }
    };
  };

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }
    },
    sky: {
      'sky-color': dark ? '#0b1521' : '#a9d4f5',
      'horizon-color': dark ? '#1f2c3b' : '#eef6fb',
      'fog-color': dark ? '#1f2c3b' : '#eef3f6',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85
    },
    light: { anchor: 'viewport', color: dark ? '#9fb4d0' : '#ffffff', intensity: dark ? 0.25 : 0.32 },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      fill('built', 'landuse', c.built, isClass('residential', 'suburb', 'neighbourhood')),
      fill('busy', 'landuse', c.busy, isClass('commercial', 'retail')),
      fill(
        'civic',
        'landuse',
        c.civic,
        isClass('school', 'university', 'college', 'kindergarten', 'library')
      ),
      fill('health', 'landuse', c.health, isClass('hospital')),
      fill('grass', 'landcover', c.park, isClass('grass', 'farmland')),
      fill('wood', 'landcover', c.wood, isClass('wood')),
      fill('sand', 'landcover', c.sand, isClass('sand')),
      fill('ice', 'landcover', dark ? '#3a4a5c' : '#eef7fb', isClass('ice')),
      fill('park', 'park', c.park),
      fill('cemetery', 'landuse', c.park, isClass('cemetery')),
      fill('pitch', 'landuse', c.sport, isClass('pitch', 'track', 'playground', 'stadium')),
      fill('water', 'water', c.water, ['!=', ['get', 'brunnel'], 'tunnel']),
      {
        id: 'waterway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: { 'line-color': c.water, 'line-width': width(8, 0.5, 14, 2, 20, 20) }
      },
      {
        id: 'runway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'aeroway',
        minzoom: 11,
        filter: isClass('runway', 'taxiway'),
        paint: {
          'line-color': c.major,
          'line-width': [
            'interpolate',
            ['exponential', 1.6],
            ['zoom'],
            11,
            2,
            18,
            ['match', ['get', 'class'], 'runway', 90, 25]
          ]
        }
      },
      ...roads(true),
      {
        id: 'building',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14.5,
        maxzoom: 15.5,
        paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingEdge }
      },
      {
        id: 'path',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14.5,
        filter: [
          'all',
          isClass('path', 'pedestrian'),
          ['==', ['geometry-type'], 'LineString'],
          ['!=', ['get', 'brunnel'], 'tunnel']
        ],
        paint: { 'line-color': dark ? c.path : c.minorEdge, 'line-width': width(14.5, 0.6, 18, 3, 22, 40) }
      },
      ...roads(false),
      {
        id: 'rail',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 11,
        filter: ['all', isClass('rail', 'transit'), ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'line-color': c.rail, 'line-width': width(11, 0.5, 15, 1.4, 20, 8) }
      },
      {
        id: 'border',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': c.border,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            2,
            ['case', ['==', ['get', 'admin_level'], 2], 0.8, 0.2],
            10,
            ['case', ['==', ['get', 'admin_level'], 2], 2, 1]
          ],
          'line-opacity': 0.7
        }
      },
      {
        id: 'building-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 15,
        filter: ['!', ['has', 'hide_3d']],
        paint: {
          'fill-extrusion-color': c.building,
          'fill-extrusion-height': [
            'interpolate',
            ['linear'],
            ['zoom'],
            15,
            0,
            16,
            ['coalesce', ['get', 'render_height'], 5]
          ],
          'fill-extrusion-base': [
            'interpolate',
            ['linear'],
            ['zoom'],
            15,
            0,
            16,
            ['coalesce', ['get', 'render_min_height'], 0]
          ],
          'fill-extrusion-opacity': 0.92,
          'fill-extrusion-vertical-gradient': true
        }
      },
      label('house-number', 'housenumber', {
        minzoom: 18,
        size: 10,
        colour: c.soft,
        layout: { 'text-field': ['get', 'housenumber'] }
      }),
      label('path-name', 'transportation_name', {
        minzoom: 16,
        size: 10.5,
        colour: c.soft,
        filter: isClass('path', 'service', 'track'),
        layout: { 'symbol-placement': 'line', 'text-max-angle': 30 }
      }),
      label('minor-name', 'transportation_name', {
        minzoom: 14.5,
        size: ['interpolate', ['linear'], ['zoom'], 14.5, 10, 18, 13],
        colour: c.soft,
        filter: isClass('minor', 'tertiary'),
        layout: { 'symbol-placement': 'line', 'text-max-angle': 30, 'symbol-spacing': 320 }
      }),
      label('major-name', 'transportation_name', {
        minzoom: 12,
        size: ['interpolate', ['linear'], ['zoom'], 12, 10.5, 18, 14],
        colour: c.ink,
        filter: isClass('primary', 'secondary', 'trunk', 'motorway'),
        layout: { 'symbol-placement': 'line', 'text-max-angle': 30, 'symbol-spacing': 380 }
      }),
      ...(
        [
          ['poi-far', 16.6, ['>=', ['get', 'rank'], 18]],
          ['poi-mid', 15.4, ['all', ['>=', ['get', 'rank'], 7], ['<', ['get', 'rank'], 18]]],
          ['poi-near', 14, ['<', ['get', 'rank'], 7]]
        ] as [string, number, ExpressionSpecification][]
      ).map(([id, minzoom, rank]) =>
        label(id, 'poi', {
          minzoom,
          filter: [
            'all',
            rank,
            ['has', 'name'],
            [
              '!',
              isClass(
                'information',
                'parking',
                'toilets',
                'atm',
                'gate',
                'bicycle_parking',
                'bollard',
                'cemetery',
                'swimming_pool'
              )
            ]
          ] as FilterSpecification,
          size: 11.5,
          layout: {
            'icon-image': ['concat', 'place:', byClass<string>((icon) => icon, 'shop')],
            'icon-size': 0.92,
            'text-anchor': 'left',
            'text-justify': 'left',
            'text-offset': [1.15, 0],
            'text-max-width': 7.5,
            'text-line-height': 1.05,
            'text-optional': true,
            'symbol-sort-key': ['get', 'rank']
          },
          paint: {
            'text-color': byClass<string>((icon) => iconInk(icon, dark), iconInk('shop', dark)),
            'text-halo-width': 1.3
          }
        })
      ),
      label('airport', 'aerodrome_label', {
        minzoom: 10,
        filter: ['has', 'iata'],
        size: 12,
        colour: iconInk('plane', dark),
        layout: {
          'text-field': ['format', NAME, {}, ' (', {}, ['get', 'iata'], {}, ')', {}],
          'icon-image': 'place:plane',
          'text-anchor': 'top',
          'text-offset': [0, 1]
        }
      }),
      label('water-name', 'water_name', {
        size: 12,
        colour: c.waterInk,
        layout: { 'text-letter-spacing': 0.08, 'text-max-width': 6 },
        paint: { 'text-halo-width': 0 }
      }),
      label('quarter', 'place', {
        minzoom: 11.5,
        maxzoom: 16,
        size: ['interpolate', ['linear'], ['zoom'], 11.5, 10, 15, 13],
        colour: c.soft,
        filter: isClass('suburb', 'neighbourhood', 'quarter'),
        layout: { 'text-transform': 'uppercase', 'text-letter-spacing': 0.1 }
      }),
      label('village', 'place', {
        minzoom: 9,
        maxzoom: 15,
        size: 12.5,
        filter: isClass('town', 'village', 'hamlet')
      }),
      label('city', 'place', {
        minzoom: 3,
        maxzoom: 13,
        size: ['interpolate', ['linear'], ['zoom'], 3, 10, 10, 19],
        filter: isClass('city')
      }),
      label('state', 'place', {
        minzoom: 4,
        maxzoom: 8,
        size: 11,
        colour: c.soft,
        filter: isClass('state'),
        layout: { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 }
      }),
      label('country', 'place', { maxzoom: 7, size: 13, bold: true, filter: isClass('country') })
    ]
  };
}
