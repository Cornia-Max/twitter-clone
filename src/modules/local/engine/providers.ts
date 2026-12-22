import { hash } from '@/kernel/rng';
import type { GeoPlace } from '@/contracts/common';

export type Utility = 'electricity' | 'gas' | 'water' | 'internet' | 'mobile';

export type PortalStyle = 'coned' | 'pge' | 'jps' | 'plain';

/** A company that really supplies homes in some place. The player's account there is simulated. */
export interface Provider {
  id: string;
  name: string;
  /** What people call it. */
  short: string;
  domain: string;
  /** Host of the page where customers see and pay bills. */
  portal: string;
  /** Their own logo where the site's icon is not it. The top of the customer area is white then. */
  logo?: string;
  /** Path of that page on the host. The rest of the host is their real website. */
  entry: string;
  /** Simulated: from the range that can never ring anywhere. */
  phone: string;
  mail: string;
  colour: string;
  /** Second colour of the house. */
  accent: string;
  style: PortalStyle;
  /** Public body rather than a company. */
  authority?: boolean;
}

const phoneOf = (id: string): string => `1-800-555-01${String(hash(`line:${id}`) % 100).padStart(2, '0')}`;

export function provider(
  id: string,
  name: string,
  short: string,
  domain: string,
  colour: string,
  accent: string,
  extra: Partial<Provider> = {}
): Provider {
  return {
    id,
    name,
    short,
    domain,
    portal: `myaccount.${domain}`,
    entry: '/',
    phone: phoneOf(id),
    mail: `customerservice@${domain}`,
    colour,
    accent,
    style: 'plain',
    ...extra
  };
}

const list = [
  // Jamaica
  provider('jps', 'Jamaica Public Service Company Limited', 'JPS', 'jpsco.com', '#fee428', '#0478ab', {
    portal: 'myjps.jpsco.com',
    mail: 'calljps@jpsco.com',
    style: 'jps'
  }),
  provider('nwc', 'National Water Commission', 'NWC', 'nwcjamaica.com', '#0b2874', '#0eb4f5', {
    portal: 'ipay.nwcjamaica.com',
    logo: 'https://www.nwcjamaica.com/images/nwclogo.png',
    authority: true
  }),
  provider('flow', 'Flow', 'Flow', 'discoverflow.co', '#001a70', '#ff3c5f', {
    portal: 'myaccount.discoverflow.co'
  }),
  provider('digicel', 'Digicel', 'Digicel', 'digicelgroup.com', '#e4002b', '#1d1d1b', {
    portal: 'mydigicel.digicelgroup.com'
  }),
  // United States
  provider(
    'coned',
    'Consolidated Edison Company of New York',
    'Con Edison',
    'coned.com',
    '#0078cf',
    '#01818a',
    {
      portal: 'www.coned.com',
      entry: '/en/login',
      style: 'coned'
    }
  ),
  provider('pge', 'Pacific Gas and Electric Company', 'PG&E', 'pge.com', '#07679b', '#fbbb36', {
    style: 'pge'
  }),
  provider('sce', 'Southern California Edison', 'SCE', 'sce.com', '#00664f', '#ffc20e'),
  provider('ladwp', 'Los Angeles Department of Water and Power', 'LADWP', 'ladwp.com', '#00558c', '#78be20', {
    authority: true
  }),
  provider('sdge', 'San Diego Gas & Electric', 'SDG&E', 'sdge.com', '#00427a', '#e4002b'),
  provider('socalgas', 'Southern California Gas Company', 'SoCalGas', 'socalgas.com', '#003a70', '#f7a800'),
  provider('fpl', 'Florida Power & Light Company', 'FPL', 'fpl.com', '#0072ce', '#78be20'),
  provider('comed', 'Commonwealth Edison Company', 'ComEd', 'comed.com', '#4f1f91', '#ff7a00', {
    portal: 'secure.comed.com'
  }),
  provider('peco', 'PECO Energy Company', 'PECO', 'peco.com', '#4f1f91', '#ff7a00', {
    portal: 'secure.peco.com'
  }),
  provider('reliant', 'Reliant Energy', 'Reliant', 'reliant.com', '#ec008c', '#3c1053'),
  provider('austin', 'Austin Energy', 'Austin Energy', 'austinenergy.com', '#005a8c', '#8dc63f', {
    portal: 'coautilities.com',
    authority: true
  }),
  provider('eversource', 'Eversource Energy', 'Eversource', 'eversource.com', '#0068b3', '#6cc24a'),
  provider('dominion', 'Dominion Energy', 'Dominion Energy', 'dominionenergy.com', '#0033a0', '#009cde'),
  provider('duke', 'Duke Energy', 'Duke Energy', 'duke-energy.com', '#00789e', '#7ab800'),
  provider('georgia', 'Georgia Power', 'Georgia Power', 'georgiapower.com', '#d22630', '#1f2a44'),
  provider('dte', 'DTE Energy', 'DTE', 'dteenergy.com', '#0a3ca2', '#00a1e0'),
  provider('scl', 'Seattle City Light', 'City Light', 'seattle.gov', '#003da5', '#00a3ad', {
    portal: 'myutilities.seattle.gov',
    authority: true
  }),
  provider('xcel', 'Xcel Energy', 'Xcel Energy', 'xcelenergy.com', '#c8102e', '#5b6770'),
  provider('srp', 'Salt River Project', 'SRP', 'srpnet.com', '#003f72', '#f2a900'),
  provider(
    'nyc-water',
    'NYC Department of Environmental Protection',
    'NYC DEP',
    'nyc.gov',
    '#1a3c8c',
    '#00a1df',
    {
      portal: 'a836-access.nyc.gov',
      mail: 'customerservice@dep.nyc.gov',
      authority: true
    }
  ),
  provider(
    'sfpuc',
    'San Francisco Public Utilities Commission',
    'SF Water',
    'sfpuc.gov',
    '#00558a',
    '#6fbe44',
    { portal: 'myaccount-water.sfpuc.gov', authority: true }
  ),
  provider('awk', 'American Water', 'American Water', 'amwater.com', '#005a9c', '#65b32e'),
  provider('xfinity', 'Comcast Xfinity', 'Xfinity', 'xfinity.com', '#6138f5', '#191919', {
    portal: 'login.xfinity.com'
  }),
  provider('spectrum', 'Charter Spectrum', 'Spectrum', 'spectrum.net', '#0062b2', '#00305b', {
    portal: 'id.spectrum.net'
  }),
  provider('att', 'AT&T', 'AT&T', 'att.com', '#009fdb', '#00388f', { portal: 'signin.att.com' }),
  provider('verizon', 'Verizon', 'Verizon', 'verizon.com', '#000000', '#ee0000', {
    portal: 'secure.verizon.com'
  }),
  provider('tmobile', 'T-Mobile', 'T-Mobile', 't-mobile.com', '#e20074', '#262626', {
    portal: 'account.t-mobile.com'
  }),
  // United Kingdom and Ireland
  provider('edf', 'EDF Energy', 'EDF', 'edfenergy.com', '#001a70', '#fe5716'),
  provider('scottishpower', 'ScottishPower', 'ScottishPower', 'scottishpower.co.uk', '#00a443', '#5c881a'),
  provider('thames', 'Thames Water', 'Thames Water', 'thameswater.co.uk', '#00519c', '#00a3e0'),
  provider(
    'unitedutilities',
    'United Utilities',
    'United Utilities',
    'unitedutilities.com',
    '#003c71',
    '#7ab800'
  ),
  provider('severn', 'Severn Trent Water', 'Severn Trent', 'stwater.co.uk', '#002f6c', '#00a9e0'),
  provider('scottishwater', 'Scottish Water', 'Scottish Water', 'scottishwater.co.uk', '#003da5', '#00aeef', {
    authority: true
  }),
  provider('bt', 'BT', 'BT', 'bt.com', '#5514b4', '#ff80ff', { portal: 'my.bt.com' }),
  provider('ee', 'EE', 'EE', 'ee.co.uk', '#007b85', '#ffe600', { portal: 'id.ee.co.uk' }),
  provider('esb', 'Electric Ireland', 'Electric Ireland', 'electricireland.ie', '#e6007e', '#51247a', {
    portal: 'youraccountonline.electricireland.ie'
  }),
  provider('uisce', 'Uisce \u00c9ireann', 'Uisce \u00c9ireann', 'water.ie', '#00587c', '#00a9ce', {
    authority: true
  }),
  provider('eir', 'eir', 'eir', 'eir.ie', '#e4002b', '#46166b', { portal: 'my.eir.ie' }),
  provider('vodafone-ie', 'Vodafone Ireland', 'Vodafone', 'vodafone.ie', '#e60000', '#4a4d4e', {
    portal: 'n.vodafone.ie'
  }),
  // Canada
  provider('torontohydro', 'Toronto Hydro', 'Toronto Hydro', 'torontohydro.com', '#00558c', '#78be20', {
    authority: true
  }),
  provider('hydroquebec', 'Hydro-Qu\u00e9bec', 'Hydro-Qu\u00e9bec', 'hydroquebec.com', '#004b87', '#f37021', {
    portal: 'session.hydroquebec.com',
    authority: true
  }),
  provider('bchydro', 'BC Hydro', 'BC Hydro', 'bchydro.com', '#00607f', '#8dc63f', {
    portal: 'app.bchydro.com',
    authority: true
  }),
  provider('enbridge', 'Enbridge Gas', 'Enbridge Gas', 'enbridgegas.com', '#ffb81c', '#33383d'),
  provider('toronto', 'City of Toronto Water', 'Toronto Water', 'toronto.ca', '#165788', '#4c9fc8', {
    portal: 'secure.toronto.ca',
    authority: true
  }),
  provider('bell', 'Bell Canada', 'Bell', 'bell.ca', '#00549a', '#111111', { portal: 'mybell.bell.ca' }),
  provider('rogers', 'Rogers', 'Rogers', 'rogers.com', '#da291c', '#1f1f1f'),
  // Australia and New Zealand
  provider('agl', 'AGL', 'AGL', 'agl.com.au', '#001cb0', '#00ffff'),
  provider('sydneywater', 'Sydney Water', 'Sydney Water', 'sydneywater.com.au', '#0061a8', '#00b2e3', {
    authority: true
  }),
  provider('yarra', 'Yarra Valley Water', 'Yarra Valley Water', 'yvw.com.au', '#00558c', '#78be20', {
    authority: true
  }),
  provider('telstra', 'Telstra', 'Telstra', 'telstra.com.au', '#0064d2', '#f96449'),
  // Europe
  provider('vattenfall', 'Vattenfall', 'Vattenfall', 'vattenfall.de', '#1964a3', '#ffda00'),
  provider('eon', 'E.ON', 'E.ON', 'eon.de', '#ea1c0a', '#1ea2b1', { portal: 'mein.eon.de' }),
  provider('bwb', 'Berliner Wasserbetriebe', 'BWB', 'bwb.de', '#0069b4', '#8dc8e8', { authority: true }),
  provider('telekom', 'Deutsche Telekom', 'Telekom', 'telekom.de', '#e20074', '#262626', {
    portal: 'accounts.login.idm.telekom.com'
  }),
  provider('edf-fr', '\u00c9lectricit\u00e9 de France', 'EDF', 'edf.fr', '#001a70', '#fe5716', {
    portal: 'particulier.edf.fr'
  }),
  provider('engie', 'ENGIE', 'ENGIE', 'engie.fr', '#00aaff', '#23d2b5', { portal: 'particuliers.engie.fr' }),
  provider('veolia', 'Veolia Eau', 'Veolia', 'veolia.fr', '#ff0000', '#333333', {
    portal: 'www.service.eau.veolia.fr'
  }),
  provider('orange', 'Orange', 'Orange', 'orange.fr', '#ff7900', '#000000', { portal: 'login.orange.fr' }),
  provider('iberdrola', 'Iberdrola', 'Iberdrola', 'iberdrola.es', '#00a443', '#ff9c1a'),
  provider('canal', 'Canal de Isabel II', 'Canal', 'canaldeisabelsegunda.es', '#0072bc', '#8cc63f', {
    portal: 'oficinavirtual.canaldeisabelsegunda.es',
    authority: true
  }),
  provider('movistar', 'Movistar', 'Movistar', 'movistar.es', '#019df4', '#5bc500'),
  provider('vattenfall-nl', 'Vattenfall', 'Vattenfall', 'vattenfall.nl', '#1964a3', '#ffda00'),
  provider('waternet', 'Waternet', 'Waternet', 'waternet.nl', '#0070b8', '#e30613', { authority: true }),
  provider('kpn', 'KPN', 'KPN', 'kpn.com', '#009900', '#0c0c0c', { portal: 'inloggen.kpn.com' }),
  // Caribbean, Africa, Asia, Latin America
  provider(
    'ttec',
    'Trinidad and Tobago Electricity Commission',
    'T&TEC',
    'ttec.co.tt',
    '#003f87',
    '#ffc72c',
    {
      authority: true
    }
  ),
  provider('wasa', 'Water and Sewerage Authority', 'WASA', 'wasa.gov.tt', '#0067b1', '#00a94f', {
    authority: true
  }),
  provider('blpc', 'Barbados Light & Power', 'BLPC', 'blpc.com.bb', '#0055a5', '#f5a800'),
  provider('bwa', 'Barbados Water Authority', 'BWA', 'barbadoswaterauthority.com', '#0076be', '#ffc600', {
    authority: true
  }),
  provider('ikeja', 'Ikeja Electric', 'Ikeja Electric', 'ikejaelectric.com', '#e31e24', '#231f20'),
  provider('lagoswater', 'Lagos Water Corporation', 'LWC', 'lagoswater.org', '#005baa', '#6dcff6', {
    authority: true
  }),
  provider('mtn', 'MTN Nigeria', 'MTN', 'mtn.ng', '#ffcb05', '#000000'),
  provider('kplc', 'Kenya Power', 'Kenya Power', 'kplc.co.ke', '#0061a8', '#f9b000', {
    portal: 'selfservice.kplc.co.ke'
  }),
  provider(
    'nairobiwater',
    'Nairobi City Water and Sewerage Company',
    'NCWSC',
    'nairobiwater.co.ke',
    '#0072bc',
    '#39b54a',
    {
      authority: true
    }
  ),
  provider('safaricom', 'Safaricom', 'Safaricom', 'safaricom.co.ke', '#4aa82e', '#e60000'),
  provider('ecg', 'Electricity Company of Ghana', 'ECG', 'ecg.com.gh', '#1c3f94', '#ffd200', {
    authority: true
  }),
  provider('gwcl', 'Ghana Water Limited', 'Ghana Water', 'gwcl.com.gh', '#0067ac', '#8bc53f', {
    authority: true
  }),
  provider('mtn-gh', 'MTN Ghana', 'MTN', 'mtn.com.gh', '#ffcb05', '#000000'),
  provider('citypower', 'City Power Johannesburg', 'City Power', 'citypower.co.za', '#003a70', '#f58220', {
    authority: true
  }),
  provider(
    'joburgwater',
    'Johannesburg Water',
    'Johannesburg Water',
    'johannesburgwater.co.za',
    '#0066b3',
    '#00a651',
    {
      authority: true
    }
  ),
  provider('telkom', 'Telkom', 'Telkom', 'telkom.co.za', '#0083c2', '#00b2e3'),
  provider('vodacom', 'Vodacom', 'Vodacom', 'vodacom.co.za', '#e60000', '#4a4d4e'),
  provider('bses', 'BSES Rajdhani Power', 'BSES', 'bsesdelhi.com', '#e2231a', '#1f4e9e'),
  provider(
    'adani',
    'Adani Electricity Mumbai',
    'Adani Electricity',
    'adanielectricity.com',
    '#0a6eb4',
    '#f04c23'
  ),
  provider('bescom', 'Bangalore Electricity Supply Company', 'BESCOM', 'bescom.co.in', '#00539b', '#f7941d', {
    authority: true
  }),
  provider('djb', 'Delhi Jal Board', 'Delhi Jal Board', 'delhijalboard.delhi.gov.in', '#0072bc', '#00a99d', {
    authority: true
  }),
  provider('jio', 'Reliance Jio', 'Jio', 'jio.com', '#0a2885', '#0078ad'),
  provider('spgroup', 'SP Services', 'SP Group', 'spgroup.com.sg', '#00a9a5', '#004d71', {
    portal: 'services.spservices.sg'
  }),
  provider('singtel', 'Singtel', 'Singtel', 'singtel.com', '#e60000', '#5c2d91'),
  provider('tepco', 'Tokyo Electric Power Company', 'TEPCO', 'tepco.co.jp', '#e60012', '#004ea2', {
    portal: 'www.kurashi.tepco.co.jp'
  }),
  provider('tokyogas', 'Tokyo Gas', 'Tokyo Gas', 'tokyo-gas.co.jp', '#0068b7', '#00a0e9', {
    portal: 'members.tokyo-gas.co.jp'
  }),
  provider(
    'tokyowater',
    'Bureau of Waterworks, Tokyo',
    'Tokyo Waterworks',
    'waterworks.metro.tokyo.lg.jp',
    '#0080c6',
    '#7ecef4',
    {
      authority: true
    }
  ),
  provider('ntt', 'NTT East', 'NTT East', 'ntt-east.co.jp', '#0091da', '#003a70'),
  provider('docomo', 'NTT Docomo', 'docomo', 'docomo.ne.jp', '#cc0033', '#333333'),
  provider('enel-br', 'Enel S\u00e3o Paulo', 'Enel', 'enel.com.br', '#461e7d', '#e61487', {
    portal: 'portalhome.enel.com.br'
  }),
  provider('sabesp', 'Sabesp', 'Sabesp', 'sabesp.com.br', '#009fe3', '#003a70', { authority: true }),
  provider('vivo', 'Vivo', 'Vivo', 'vivo.com.br', '#660099', '#eb3c7d', { portal: 'meuvivo.vivo.com.br' }),
  provider('cfe', 'Comisi\u00f3n Federal de Electricidad', 'CFE', 'cfe.mx', '#008e5a', '#63666a', {
    portal: 'app.cfe.mx',
    authority: true
  }),
  provider('sacmex', 'SACMEX', 'SACMEX', 'sacmex.cdmx.gob.mx', '#9f2241', '#bc955c', { authority: true }),
  provider('telmex', 'Telmex', 'Telmex', 'telmex.com', '#0084d6', '#00c3f0'),
  provider('telcel', 'Telcel', 'Telcel', 'telcel.com', '#002a86', '#00a9e0'),
  // Lenders and insurers
  provider('rocket', 'Rocket Mortgage', 'Rocket Mortgage', 'rocketmortgage.com', '#de3341', '#1c1c1c'),
  provider('nht', 'National Housing Trust', 'NHT', 'nht.gov.jm', '#00713d', '#ffc20e', { authority: true }),
  provider(
    'nationwide',
    'Nationwide Building Society',
    'Nationwide',
    'nationwide.co.uk',
    '#011546',
    '#e61e2a',
    {
      portal: 'onlinebanking.nationwide.co.uk'
    }
  ),
  provider(
    'statefarm',
    'State Farm Fire and Casualty Company',
    'State Farm',
    'statefarm.com',
    '#d62311',
    '#2d2a26',
    {
      portal: 'auth.proofing.statefarm.com'
    }
  ),
  provider('gkgi', 'GK General Insurance Company', 'GK Insurance', 'gkgeneral.com', '#003da5', '#f9a01b'),
  provider('aviva', 'Aviva Insurance', 'Aviva', 'aviva.co.uk', '#004fb6', '#ffd900', {
    portal: 'www.direct.aviva.co.uk'
  }),
  provider('intact', 'Intact Insurance', 'Intact', 'intact.ca', '#c4161c', '#4a4a4a'),
  provider('axa', 'AXA', 'AXA', 'axa.com', '#00008f', '#ff1721'),
  // City halls
  provider('sfgov', 'City and County of San Francisco', 'SF.gov', 'sf.gov', '#4f66ee', '#212123', {
    portal: 'permits.sf.gov',
    authority: true
  }),
  provider('nycgov', 'City of New York', 'NYC', 'nyc.gov', '#1a3c8c', '#fcb315', {
    portal: 'a810-dobnow.nyc.gov',
    authority: true
  }),
  provider('lacity', 'City of Los Angeles', 'LA City', 'lacity.gov', '#1b4e8b', '#f3b229', {
    authority: true
  }),
  provider(
    'ksamc',
    'Kingston and St. Andrew Municipal Corporation',
    'KSAMC',
    'ksamc.gov.jm',
    '#0b6b3a',
    '#f7c600',
    {
      authority: true
    }
  ),
  provider(
    'westminster',
    'Westminster City Council',
    'Westminster',
    'westminster.gov.uk',
    '#0b2d71',
    '#b8203e',
    {
      authority: true
    }
  ),
  provider('torontocity', 'City of Toronto', 'Toronto', 'toronto.ca', '#165788', '#221f1f', {
    portal: 'www.toronto.ca',
    entry: '/services-payments/account',
    authority: true
  })
];

export const PROVIDERS: Record<string, Provider> = Object.fromEntries(list.map((one) => [one.id, one]));

export type Supply = Partial<Record<Utility, string>>;

const COUNTRY: Record<string, Supply> = {
  JM: { electricity: 'jps', water: 'nwc', internet: 'flow', mobile: 'digicel' },
  US: { water: 'awk', internet: 'xfinity', mobile: 'verizon' },
  GB: { electricity: 'edf', gas: 'edf', water: 'thames', internet: 'bt', mobile: 'ee' },
  IE: { electricity: 'esb', gas: 'esb', water: 'uisce', internet: 'eir', mobile: 'vodafone-ie' },
  CA: { electricity: 'torontohydro', gas: 'enbridge', water: 'toronto', internet: 'bell', mobile: 'rogers' },
  AU: { electricity: 'agl', gas: 'agl', water: 'sydneywater', internet: 'telstra', mobile: 'telstra' },
  DE: { electricity: 'eon', gas: 'eon', water: 'bwb', internet: 'telekom', mobile: 'telekom' },
  FR: { electricity: 'edf-fr', gas: 'engie', water: 'veolia', internet: 'orange', mobile: 'orange' },
  ES: {
    electricity: 'iberdrola',
    gas: 'iberdrola',
    water: 'canal',
    internet: 'movistar',
    mobile: 'movistar'
  },
  NL: {
    electricity: 'vattenfall-nl',
    gas: 'vattenfall-nl',
    water: 'waternet',
    internet: 'kpn',
    mobile: 'kpn'
  },
  TT: { electricity: 'ttec', water: 'wasa', internet: 'flow', mobile: 'digicel' },
  BB: { electricity: 'blpc', water: 'bwa', internet: 'flow', mobile: 'digicel' },
  NG: { electricity: 'ikeja', water: 'lagoswater', internet: 'mtn', mobile: 'mtn' },
  KE: { electricity: 'kplc', water: 'nairobiwater', internet: 'safaricom', mobile: 'safaricom' },
  GH: { electricity: 'ecg', water: 'gwcl', internet: 'mtn-gh', mobile: 'mtn-gh' },
  ZA: { electricity: 'citypower', water: 'joburgwater', internet: 'telkom', mobile: 'vodacom' },
  IN: { electricity: 'bses', water: 'djb', internet: 'jio', mobile: 'jio' },
  SG: { electricity: 'spgroup', water: 'spgroup', gas: 'spgroup', internet: 'singtel', mobile: 'singtel' },
  JP: { electricity: 'tepco', gas: 'tokyogas', water: 'tokyowater', internet: 'ntt', mobile: 'docomo' },
  BR: { electricity: 'enel-br', water: 'sabesp', internet: 'vivo', mobile: 'vivo' },
  MX: { electricity: 'cfe', water: 'sacmex', internet: 'telmex', mobile: 'telcel' }
};

/** Narrower than the country: the first line that fits the city or the region wins. */
const LOCAL: { country: string; city?: RegExp; region?: RegExp; supply: Supply }[] = [
  {
    country: 'US',
    city: /^(new york|manhattan|brooklyn|queens|bronx|staten island|yonkers|white plains|new rochelle)/i,
    supply: {
      electricity: 'coned',
      water: 'nyc-water',
      internet: 'spectrum',
      mobile: 'verizon'
    }
  },
  {
    country: 'US',
    city: /^san francisco/i,
    supply: { electricity: 'pge', gas: 'pge', water: 'sfpuc', internet: 'xfinity', mobile: 'tmobile' }
  },
  {
    country: 'US',
    city: /^los angeles/i,
    supply: {
      electricity: 'ladwp',
      gas: 'socalgas',
      water: 'ladwp',
      internet: 'spectrum',
      mobile: 'tmobile'
    }
  },
  { country: 'US', city: /^san diego/i, supply: { electricity: 'sdge', gas: 'sdge', internet: 'spectrum' } },
  {
    country: 'US',
    city: /^(anaheim|irvine|long beach|santa ana|santa monica|riverside|san bernardino|ontario|malibu|pomona)/i,
    supply: { electricity: 'sce', gas: 'socalgas', internet: 'spectrum' }
  },
  {
    country: 'US',
    city: /^austin/i,
    supply: { electricity: 'austin', water: 'austin', internet: 'spectrum' }
  },
  { country: 'US', city: /^seattle/i, supply: { electricity: 'scl', water: 'scl' } },
  { country: 'US', region: /california/i, supply: { electricity: 'pge', gas: 'pge' } },
  { country: 'US', region: /florida/i, supply: { electricity: 'fpl' } },
  { country: 'US', region: /texas/i, supply: { electricity: 'reliant', internet: 'att', mobile: 'att' } },
  { country: 'US', region: /illinois/i, supply: { electricity: 'comed' } },
  { country: 'US', region: /pennsylvania/i, supply: { electricity: 'peco', gas: 'peco' } },
  {
    country: 'US',
    region: /massachusetts|connecticut|new hampshire/i,
    supply: { electricity: 'eversource', gas: 'eversource' }
  },
  { country: 'US', region: /virginia/i, supply: { electricity: 'dominion' } },
  { country: 'US', region: /carolina|indiana|ohio|kentucky/i, supply: { electricity: 'duke' } },
  { country: 'US', region: /georgia/i, supply: { electricity: 'georgia', mobile: 'att' } },
  { country: 'US', region: /michigan/i, supply: { electricity: 'dte', gas: 'dte' } },
  { country: 'US', region: /colorado|minnesota/i, supply: { electricity: 'xcel', gas: 'xcel' } },
  { country: 'US', region: /arizona/i, supply: { electricity: 'srp' } },
  {
    country: 'GB',
    region: /scotland/i,
    supply: { electricity: 'scottishpower', gas: 'scottishpower', water: 'scottishwater' }
  },
  { country: 'GB', city: /manchester|liverpool|salford|preston/i, supply: { water: 'unitedutilities' } },
  { country: 'GB', city: /birmingham|coventry|nottingham|leicester|derby/i, supply: { water: 'severn' } },
  {
    country: 'CA',
    region: /qu[e\u00e9]bec/i,
    supply: { electricity: 'hydroquebec', gas: undefined, water: undefined }
  },
  {
    country: 'CA',
    region: /british columbia/i,
    supply: { electricity: 'bchydro', gas: undefined, water: undefined }
  },
  { country: 'AU', city: /melbourne/i, supply: { water: 'yarra' } },
  { country: 'DE', city: /berlin/i, supply: { electricity: 'vattenfall', gas: 'vattenfall' } },
  { country: 'IN', city: /mumbai/i, supply: { electricity: 'adani', water: undefined } },
  { country: 'IN', city: /bengaluru|bangalore/i, supply: { electricity: 'bescom', water: undefined } }
];

/** Who really supplies a home there. Empty where nobody has looked it up yet. */
export function suppliersAt({ countryCode, city, region }: GeoPlace): Supply {
  const country = COUNTRY[countryCode.toUpperCase()] ?? {};
  const near = LOCAL.find(
    (one) =>
      one.country === countryCode.toUpperCase() &&
      (one.city ? one.city.test(city) : one.region ? one.region.test(region) : false)
  );
  const supply = { ...country, ...near?.supply };
  return Object.fromEntries(Object.entries(supply).filter(([, id]) => id));
}

const LENDER: Record<string, string> = { US: 'rocket', JM: 'nht', GB: 'nationwide' };
export const lenderAt = ({ countryCode }: GeoPlace): string | undefined => LENDER[countryCode.toUpperCase()];

const INSURER: Record<string, string> = { US: 'statefarm', JM: 'gkgi', GB: 'aviva', CA: 'intact' };
export const insurerAt = ({ countryCode }: GeoPlace): string => INSURER[countryCode.toUpperCase()] ?? 'axa';

const HALLS: [string, RegExp, string][] = [
  ['US', /^san francisco/i, 'sfgov'],
  ['US', /^(new york|manhattan|brooklyn|queens|bronx|staten island)/i, 'nycgov'],
  ['US', /^los angeles/i, 'lacity'],
  ['JM', /^(kingston|half way tree|new kingston)/i, 'ksamc'],
  ['GB', /^(london|westminster|city of westminster)/i, 'westminster'],
  ['CA', /^toronto/i, 'torontocity']
];

/** Who runs the place. Known by name where nobody has looked up a website: `.example` leads nowhere real. */
export function hallAt({ city, countryCode }: GeoPlace): Provider {
  const known = HALLS.find(([country, name]) => country === countryCode.toUpperCase() && name.test(city));
  if (known) return PROVIDERS[known[2]];
  const slug =
    city
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '') || 'town';
  return provider(`hall-${slug}`, `City of ${city}`, city, `${slug}.example`, '#23527c', '#7a5c00', {
    portal: `services.${slug}.example`,
    authority: true
  });
}

const BUSINESS_BANK: Record<string, [name: string, short: string, domain: string, colour: string]> = {
  US: ['JPMorgan Chase Commercial Banking', 'Chase', 'chase.com', '#117aca'],
  JM: ['National Commercial Bank Jamaica', 'NCB', 'jncb.com', '#00447c'],
  GB: ['Barclays Business Banking', 'Barclays', 'barclays.co.uk', '#00aeef'],
  DE: ['Berliner Sparkasse Gewerbekunden', 'Sparkasse', 'berliner-sparkasse.de', '#ff0000'],
  CA: ['RBC Commercial Banking', 'RBC', 'rbc.com', '#005daa'],
  AU: ['Commonwealth Bank Business', 'CommBank', 'commbank.com.au', '#ffcc00']
};
/** Who lends against commercial property there. */
export function businessBankAt({ city, countryCode }: GeoPlace): Provider {
  const known = BUSINESS_BANK[countryCode.toUpperCase()];
  if (known)
    return provider(`bank-${countryCode.toLowerCase()}`, known[0], known[1], known[2], known[3], '#333333');
  const { portal, ...hall } = hallAt({ city, countryCode } as GeoPlace);
  const domain = `bank-${portal.replace(/^services\./, '').replace(/[^a-z0-9.-]/g, '')}`;
  return provider(
    `${hall.id}-bank`,
    `${city} Commercial Bank`,
    `${city} Bank`,
    domain.endsWith('.example') ? domain : `${domain}.example`,
    '#1f3a5f',
    '#8a6d3b'
  );
}
