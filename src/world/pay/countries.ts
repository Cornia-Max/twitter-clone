import type { Actor } from '@/contracts/actors';

/** How one gives somebody an account where they live. */
export interface BankingPlace {
  country: string;
  /** Which details a transfer needs there. */
  form: 'us' | 'iban' | 'gb' | 'jm' | 'swift';
  /** Banks people there really use, with their SWIFT code without the last letters. */
  banks: [name: string, swift: string][];
  /** 'DE' and the length of what follows the check digits. */
  iban?: [prefix: string, digits: number];
  branches?: string[];
  /** Digits of an account number. Default 10. */
  digits?: number;
  payPal: boolean;
  stripe: boolean;
}

const place = (
  country: string,
  form: BankingPlace['form'],
  banks: [string, string][],
  more: Partial<BankingPlace> = {}
): BankingPlace => ({ country, form, banks, payPal: true, stripe: true, ...more });

const PLACES: [RegExp, BankingPlace][] = [
  [
    /jamaica|kingston|montego bay|portmore|mandeville|ocho rios|negril/i,
    place(
      'Jamaica',
      'jm',
      [
        ['National Commercial Bank Jamaica', 'JNCBJMK'],
        ['Scotiabank Jamaica', 'NOSCJMK'],
        ['JN Bank', 'JNBSJMK'],
        ['Sagicor Bank Jamaica', 'PCBJJMK']
      ],
      {
        branches: ['Half Way Tree', 'New Kingston', 'Liguanea', 'Portmore', 'Montego Bay', 'Mandeville'],
        digits: 9,
        stripe: false
      }
    )
  ],
  [
    /united kingdom|england|scotland|wales|london|leeds|manchester|birmingham|glasgow|\buk\b/i,
    place(
      'United Kingdom',
      'gb',
      [
        ['Barclays', 'BARCGB2'],
        ['Monzo', 'MONZGB2'],
        ['Lloyds Bank', 'LOYDGB2']
      ],
      { digits: 8 }
    )
  ],
  [
    /germany|berlin|munich|münchen|hamburg|cologne|frankfurt/i,
    place(
      'Germany',
      'iban',
      [
        ['Sparkasse', 'SPKDDE2'],
        ['N26', 'NTSBDEB'],
        ['ING', 'INGDDEF']
      ],
      { iban: ['DE', 18] }
    )
  ],
  [
    /france|paris|lyon/i,
    place(
      'France',
      'iban',
      [
        ['BNP Paribas', 'BNPAFRP'],
        ['Boursorama Banque', 'BOUSFRP']
      ],
      { iban: ['FR', 23] }
    )
  ],
  [
    /spain|madrid|barcelona/i,
    place(
      'Spain',
      'iban',
      [
        ['BBVA', 'BBVAESM'],
        ['CaixaBank', 'CAIXESB']
      ],
      { iban: ['ES', 20] }
    )
  ],
  [/italy|milan|rome|roma/i, place('Italy', 'iban', [['Intesa Sanpaolo', 'BCITITM']], { iban: ['IT', 23] })],
  [
    /netherlands|amsterdam|rotterdam/i,
    place('Netherlands', 'iban', [['bunq', 'BUNQNL2']], { iban: ['NL', 14] })
  ],
  [/poland|warsaw|krak/i, place('Poland', 'iban', [['PKO Bank Polski', 'BPKOPLP']], { iban: ['PL', 24] })],
  [
    /portugal|lisbon|porto\b/i,
    place('Portugal', 'iban', [['Millennium BCP', 'BCOMPTP']], { iban: ['PT', 21] })
  ],
  [/ireland|dublin/i, place('Ireland', 'iban', [['AIB', 'AIBKIE2']], { iban: ['IE', 18] })],
  [/sweden|stockholm/i, place('Sweden', 'iban', [['Swedbank', 'SWEDSES']], { iban: ['SE', 20] })],
  [/norway|oslo/i, place('Norway', 'iban', [['DNB', 'DNBANOK']], { iban: ['NO', 11] })],
  [/greece|athens/i, place('Greece', 'iban', [['Alpha Bank', 'CRBAGRA']], { iban: ['GR', 23] })],
  [/romania|bucharest/i, place('Romania', 'iban', [['Banca Transilvania', 'BTRLRO2']], { iban: ['RO', 20] })],
  [/croatia|zagreb/i, place('Croatia', 'iban', [['Zagrebačka banka', 'ZABAHR2']], { iban: ['HR', 17] })],
  [/austria|vienna/i, place('Austria', 'iban', [['Erste Bank', 'GIBAATW']], { iban: ['AT', 16] })],
  [/belgium|brussels|antwerp|ghent/i, place('Belgium', 'iban', [['KBC', 'KREDBEB']], { iban: ['BE', 12] })],
  [
    /switzerland|zurich|zürich|geneva|lausanne/i,
    place('Switzerland', 'iban', [['UBS', 'UBSWCHZ']], { iban: ['CH', 17] })
  ],
  [/denmark|copenhagen/i, place('Denmark', 'iban', [['Danske Bank', 'DABADKK']], { iban: ['DK', 14] })],
  [/finland|helsinki/i, place('Finland', 'iban', [['Nordea', 'NDEAFIH']], { iban: ['FI', 14] })],
  [/czech|prague|brno/i, place('Czechia', 'iban', [['Česká spořitelna', 'GIBACZP']], { iban: ['CZ', 20] })],
  [/hungary|budapest/i, place('Hungary', 'iban', [['OTP Bank', 'OTPVHUH']], { iban: ['HU', 24] })],
  [
    /serbia|belgrade/i,
    place('Serbia', 'iban', [['Banca Intesa Beograd', 'DBDBRSB']], { iban: ['RS', 18], stripe: false })
  ],
  [/slovenia|ljubljana/i, place('Slovenia', 'iban', [['NLB', 'LJBASI2']], { iban: ['SI', 15] })],
  [/slovakia|bratislava/i, place('Slovakia', 'iban', [['Tatra banka', 'TATRSKB']], { iban: ['SK', 20] })],
  [/estonia|tallinn/i, place('Estonia', 'iban', [['Swedbank', 'HABAEE2']], { iban: ['EE', 16] })],
  [/lithuania|vilnius/i, place('Lithuania', 'iban', [['Swedbank', 'HABALT2']], { iban: ['LT', 16] })],
  [
    /emirates|dubai|abu dhabi/i,
    place('United Arab Emirates', 'iban', [['Emirates NBD', 'EBILAEA']], { iban: ['AE', 19] })
  ],
  [
    /israel|tel aviv/i,
    place('Israel', 'iban', [['Bank Hapoalim', 'POALILI']], { iban: ['IL', 19], stripe: false })
  ],
  [
    /turkey|türkiye|istanbul|ankara/i,
    place('Turkey', 'iban', [['Garanti BBVA', 'TGBATRI']], { iban: ['TR', 22], payPal: false, stripe: false })
  ],
  [
    /ukraine|kyiv/i,
    place('Ukraine', 'iban', [['PrivatBank', 'PBANUA2']], { iban: ['UA', 25], stripe: false })
  ],
  [
    /pakistan|karachi|lahore/i,
    place('Pakistan', 'iban', [['HBL', 'HABBPKK']], { iban: ['PK', 20], payPal: false, stripe: false })
  ],
  [
    /nigeria|lagos|abuja/i,
    place(
      'Nigeria',
      'swift',
      [
        ['Guaranty Trust Bank', 'GTBINGL'],
        ['Access Bank', 'ABNGNGL']
      ],
      { payPal: false, stripe: false }
    )
  ],
  [/ghana|accra/i, place('Ghana', 'swift', [['Ecobank Ghana', 'ECOCGHA']], { payPal: false, stripe: false })],
  [/kenya|nairobi/i, place('Kenya', 'swift', [['Equity Bank', 'EQBLKEN']], { stripe: false })],
  [
    /south africa|cape town|johannesburg/i,
    place('South Africa', 'swift', [['First National Bank', 'FIRNZAJ']], { stripe: false })
  ],
  [/egypt|cairo/i, place('Egypt', 'swift', [['Banque Misr', 'BMISEGC']], { stripe: false })],
  [
    /india|bengaluru|bangalore|pune|mumbai|delhi/i,
    place(
      'India',
      'swift',
      [
        ['HDFC Bank', 'HDFCINB'],
        ['ICICI Bank', 'ICICINB']
      ],
      { digits: 14 }
    )
  ],
  [
    /bangladesh|dhaka/i,
    place('Bangladesh', 'swift', [['BRAC Bank', 'BRAKBDD']], { payPal: false, stripe: false })
  ],
  [
    /philippines|manila|cebu/i,
    place('Philippines', 'swift', [['BDO Unibank', 'BNORPHM']], { stripe: false })
  ],
  [/indonesia|jakarta/i, place('Indonesia', 'swift', [['Bank Central Asia', 'CENAIDJ']], { stripe: false })],
  [/vietnam|hanoi/i, place('Vietnam', 'swift', [['Vietcombank', 'BFTVVNV']], { stripe: false })],
  [/thailand|bangkok/i, place('Thailand', 'swift', [['Kasikornbank', 'KASITHB']])],
  [/malaysia|kuala lumpur/i, place('Malaysia', 'swift', [['Maybank', 'MBBEMYK']])],
  [/singapore/i, place('Singapore', 'swift', [['DBS Bank', 'DBSSSGS']])],
  [/japan|tokyo|osaka/i, place('Japan', 'swift', [['MUFG Bank', 'BOTKJPJ']], { digits: 7 })],
  [/korea|seoul/i, place('South Korea', 'swift', [['KB Kookmin Bank', 'CZNBKRS']], { stripe: false })],
  [
    /\bchina\b|beijing|shanghai|shenzhen|hangzhou/i,
    place('China', 'swift', [['ICBC', 'ICBKCNB']], { digits: 19, payPal: false, stripe: false })
  ],
  [/hong kong/i, place('Hong Kong', 'swift', [['HSBC Hong Kong', 'HSBCHKH']], { digits: 12 })],
  [/taiwan|taipei/i, place('Taiwan', 'swift', [['CTBC Bank', 'CTCBTWT']], { digits: 12, stripe: false })],
  [
    /new zealand|auckland|wellington/i,
    place('New Zealand', 'swift', [['ANZ Bank New Zealand', 'ANZBNZ2']], { digits: 15 })
  ],
  [
    /trinidad|port of spain/i,
    place('Trinidad and Tobago', 'swift', [['Republic Bank', 'RBNKTTP']], { digits: 12, stripe: false })
  ],
  [
    /australia|melbourne|sydney/i,
    place('Australia', 'swift', [['Commonwealth Bank', 'CTBAAU2']], { digits: 9 })
  ],
  [
    /canada|toronto|vancouver|montreal/i,
    place(
      'Canada',
      'swift',
      [
        ['RBC Royal Bank', 'ROYCCAT'],
        ['TD Canada Trust', 'TDOMCAT']
      ],
      { digits: 7 }
    )
  ],
  [
    /brazil|brasil|são paulo|rio de/i,
    place('Brazil', 'swift', [['Itaú Unibanco', 'ITAUBRS']], { digits: 8 })
  ],
  [/mexico/i, place('Mexico', 'swift', [['BBVA México', 'BCMRMXM']], { digits: 18 })],
  [/argentina|buenos aires/i, place('Argentina', 'swift', [['Banco Galicia', 'GABAARB']], { stripe: false })],
  [/colombia|bogot/i, place('Colombia', 'swift', [['Bancolombia', 'COLOCOB']], { stripe: false })]
];

const US = place('United States', 'us', [
  ['Bank of America', 'BOFAUS3'],
  ['Wells Fargo', 'WFBIUS6'],
  ['Capital One', 'HIBKUS4'],
  ['Ally Bank', 'ALLYUS3'],
  ['U.S. Bank', 'USBKUS4']
]);

/** Where somebody banks. Whoever says nothing about where they live banks where most of them do. */
export const bankingPlace = (actor: Pick<Actor, 'location'>): BankingPlace =>
  PLACES.find(([where]) => where.test(actor.location ?? ''))?.[1] ?? US;

/** Every country somebody here can have a bank in, home first. */
export const BANKING_COUNTRIES: string[] = [
  US.country,
  ...PLACES.map(([, { country }]) => country).sort((a, b) => a.localeCompare(b))
];
