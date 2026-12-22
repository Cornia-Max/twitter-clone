import { hash } from '@/kernel/rng';
import { crowd } from '../personas';
import type { Actor } from '@/contracts/actors';

/** What can be heard of somebody. */
export interface Speaker {
  /** The same seed sounds the same for good. */
  seed: string;
  /** Recordings and phone menus sound like the machines they are. */
  machine?: boolean;
  gender: 'female' | 'male';
  age?: number;
  /** How they speak English, best fit first: 'en-IN'. */
  accents: string[];
}

/** First names whose bearer is nearly always one or the other, from all over. The rest is guessed from the ending. */
const WOMEN = new Set(
  'aaliyah abigail ada adaeze agnieszka agnes aiko aisha alejandra alexis alice alina alison allison alma amanda amara amber amelia amina amy ana anaya andrea angel angela angelica anita anjali ann anna anne annette annika antonia april ariana asha ashley astrid audrey ava ayesha barbara beatrice beatriz becky bella bernice beth bethany betty beverly bianca blessing bonnie brenda brianna bridget brittany camila candice carla carmen carol caroline carolyn catherine cecilia charlotte chelsea cheryl chiamaka chioma chloe christina christine cindy claire clara claudia colleen connie courtney crystal cynthia daisy dana daniela danielle dawn deborah debra deepa denise diana diane dina divya dolores donna dorothy edith eileen elaine eleanor elena elif elizabeth ella ellen emily emma erica erin esther ethel eva evelyn faith fatima fiona florence frances francesca gabriela gail genevieve georgia gina giulia gladys gloria grace greta gwen hailey haley hana hannah harriet hazel heather heidi helen helga hilary holly imani ines ingrid irene iris isabel isabella isla ivy jackie jacqueline jade jane janet janice jasmine jean jennifer jenny jessica jill joan joanna joanne josephine joy joyce judith judy julia julie june karen kate katherine kathleen kathryn katie kavya kayla kelly keisha kerry kiara kim kimberly kristen kristin latoya laura lauren leah leila lena leticia lily linda lisa liz lois lola lori louise lucia lucy lydia lynn mabel maeve maggie mandy margaret maria marie marina marjorie marlene martha mary maureen megan mei melanie melissa mercy mia michelle mildred miriam molly monica nadia nancy naomi natalie neha nicole nina noor nora norma olivia pam pamela patricia paula pauline peggy phoebe phyllis pooja priya rachel rebecca regina renee rhonda rita robin rosa rose rosemary ruby ruth sabrina sadie sally samantha sandra sara sarah shannon sharon sheila shelly sherry shirley shreya simone siobhan sofia sonia sophia sophie stacy stella stephanie sue susan suzanne sylvia tamara tammy tanisha tanya tara teresa tiffany tina tracy trisha tyra ursula valerie vanessa vera veronica vicki victoria violet virginia wendy whitney yasmin yolanda yuki yvette yvonne zainab zoe'.split(
    ' '
  )
);
const MEN = new Set(
  'aaron abdul abel abraham adam adrian ahmed alan albert alberto alejandro alessio alex alexander alfred ali amir amit anders andre andrew aniket anil anthony anton antonio arjun arthur ben benjamin bilal bill billy bob brad bradley brandon brian bruce bruno caleb calvin cameron carl carlos cedric chad charles chris christian christopher chuka clarence clive colin connor craig curtis cyril daisuke dale daniel danny darius darnell darren dave david dean deepak dennis derek derrick desmond devon diego dmitri dominic don donald doug douglas duane dwayne dwight dylan earl ed eddie edgar edward edwin eli elijah emeka emmanuel enrique eric erik ethan eugene evan felix femi fernando filip finn francis francisco frank fred gabriel garfield gary gaurav gavin geoffrey george gerald gilbert glen glenn gordon graham grant greg gregory harold haruto harry hassan hector henry herbert hiro howard hugo ian ibrahim isaac ivan jack jacob jaime jake jamal james jason javier jay jeff jeffrey jeremy jerome jerry jesse jim jimmy joe joel john johnny jon jonathan jordan jorge jose joseph josh joshua juan julian justin karl keith ken kenneth kevin kofi kurt kwame kyle lamar lance larry lawrence lee leo leon leonard leroy lewis liam lloyd louis lucas luis luke malik manuel marco marcus mario mark martin marvin matt matthew maurice max melvin michael miguel mike mohamed mohammed moses nathan neil nicholas nick nigel noah norman obinna oliver omar oscar otis pablo patrick paul pedro perry pete peter phil philip rafael rahul raj rajesh ralph ramon randy raul ravi ray raymond reggie rhys ricardo richard rick ricky rob robert roberto rodney roger rohan roland ron ronald ross roy russell ryan sam samuel sanjay scott sean sebastian sergio seth shane shaun simon stanley stephen steve steven stuart suresh ted terrence terry theo thomas tim timothy toby todd tom tomas tommy tony travis trevor tunde tyler tyrone vernon victor vijay vikram vincent wade walter warren wayne wesley will william winston xavier yusuf zachary'.split(
    ' '
  )
);

const plain = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[^\p{L}\s'-]/gu, '')
    .toLowerCase();

/** From a first name alone; undefined when it could be anybody. */
export function genderOfName(name: string): Speaker['gender'] | undefined {
  const words = plain(name).split(/\s+/).filter(Boolean);
  if (/^(mr|sir|herr|señor|father|uncle)$/.test(words[0] ?? '')) return 'male';
  if (/^(mrs|ms|miss|madam|frau|señora|sister|aunt|auntie)$/.test(words[0] ?? '')) return 'female';
  const first = words.find((word) => !/^(dr|prof|officer|sgt|sergeant|captain|the)$/.test(word)) ?? '';
  if (WOMEN.has(first)) return 'female';
  if (MEN.has(first)) return 'male';
  // Real first names of women end this way in most languages; handles and companies are too long or too short for it.
  if (/^\p{L}{3,9}$/u.test(first) && /(a|ie|ine|elle|ette|lyn|isha)$/.test(first)) return 'female';
  return undefined;
}

/**
 * How English sounds where somebody is from. The first entries are exact, the later ones the nearest that devices really
 * have: there is no Jamaican voice on any of them, and a Nigerian or British one is less wrong than an American.
 */
const ACCENTS: [RegExp, string[]][] = [
  [
    /\b(jamaica|kingston|montego|mandeville|spanish town|trinidad|barbados|bahamas|guyana|caribbean)\b/,
    ['en-JM', 'en-TT', 'en-NG', 'en-GB']
  ],
  [/\b(scotland|glasgow|edinburgh|aberdeen)\b/, ['en-SCOTLAND', 'en-GB']],
  [/\b(northern ireland|belfast|dublin|cork|galway|ireland)\b/, ['en-IE', 'en-GB']],
  [
    /\b(uk|united kingdom|england|britain|wales|london|manchester|birmingham|leeds|liverpool|bristol|sheffield|cardiff|nottingham|brighton)\b/,
    ['en-GB']
  ],
  [
    /\b(india|mumbai|delhi|bengaluru|bangalore|pune|hyderabad|chennai|kolkata|noida|gurugram|gurgaon|jaipur|ahmedabad|kochi)\b/,
    ['en-IN', 'en-GB']
  ],
  [
    /\b(pakistan|karachi|lahore|islamabad|bangladesh|dhaka|sri lanka|colombo|nepal|kathmandu)\b/,
    ['en-PK', 'en-IN', 'en-GB']
  ],
  [/\b(new zealand|auckland|wellington|christchurch)\b/, ['en-NZ', 'en-AU', 'en-GB']],
  [/\b(australia|sydney|melbourne|brisbane|perth|adelaide)\b/, ['en-AU', 'en-GB']],
  [/\b(south africa|cape town|johannesburg|durban|pretoria|zimbabwe|harare|namibia)\b/, ['en-ZA', 'en-GB']],
  [/\b(nigeria|lagos|abuja|ibadan|ghana|accra|cameroon)\b/, ['en-NG', 'en-GH', 'en-KE', 'en-GB']],
  [
    /\b(kenya|nairobi|uganda|kampala|tanzania|rwanda|kigali|ethiopia)\b/,
    ['en-KE', 'en-TZ', 'en-NG', 'en-GB']
  ],
  [/\b(philippines|manila|cebu|quezon|davao)\b/, ['en-PH', 'en-US']],
  [/\b(singapore|malaysia|kuala lumpur|hong kong)\b/, ['en-SG', 'en-HK', 'en-GB']],
  [
    /\b(canada|toronto|vancouver|montreal|ottawa|calgary|usa|united states|america|mexico|brazil|argentina|colombia|chile|peru|japan|tokyo|korea|seoul|taiwan|israel)\b/,
    ['en-US', 'en-CA']
  ],
  // Europeans learn it from both; to the ear it is nearer to London.
  [
    /\b(germany|berlin|munich|hamburg|france|paris|spain|madrid|barcelona|italy|milan|rome|netherlands|amsterdam|sweden|stockholm|norway|oslo|denmark|copenhagen|poland|warsaw|portugal|lisbon|greece|athens|turkey|istanbul|ukraine|kyiv|romania|egypt|cairo|saudi|dubai|emirates|belgium|austria|vienna|switzerland|zurich|finland|helsinki|czech|prague|hungary|budapest|morocco)\b/,
    ['en-GB', 'en-IE', 'en-US']
  ]
];
/** Names say as much where nothing else is known: the agent who answers for a company. */
const BY_NAME: [RegExp, string[]][] = [
  [
    /^(aditi|aditya|amit|anil|aniket|anjali|arjun|asha|deepa|deepak|divya|gaurav|kavya|neha|pooja|priya|rahul|raj|rajesh|ravi|rohan|sanjay|shreya|sunita|suresh|vijay|vikram)$/,
    ['en-IN', 'en-GB']
  ],
  [/^(aoife|ciaran|declan|eoin|maeve|niamh|oisin|padraig|saoirse|siobhan)$/, ['en-IE', 'en-GB']],
  [
    /^(adaeze|chiamaka|chidi|chioma|chuka|emeka|femi|funke|kofi|kwame|ngozi|obinna|tunde|yemi)$/,
    ['en-NG', 'en-KE', 'en-GB']
  ],
  [/^(alistair|clive|fiona|gareth|graham|imogen|nigel|poppy|rhys|rupert)$/, ['en-GB']]
];

export function accentsOf(place: string | undefined, name = ''): string[] {
  const where = (place ?? '').toLowerCase();
  const first = plain(name).split(/\s+/)[0] ?? '';
  return (
    (where && ACCENTS.find(([at]) => at.test(where))?.[1]) ||
    (!where && BY_NAME.find(([names]) => names.test(first))?.[1]) || ['en-US', 'en-CA']
  );
}

const either = (seed: string): Speaker['gender'] => (hash(`gender:${seed}`) % 2 ? 'female' : 'male');

/** What the world knows about somebody, turned into how they sound. */
export function speakerOf(actor: Actor): Speaker {
  const life = crowd.get().lives[actor.id];
  const portrait = /portraits\/(men|women)\//.exec(actor.avatarUrl ?? '')?.[1];
  const about = `${actor.headline ?? ''} ${actor.bio ?? ''}`.toLowerCase();
  return {
    seed: actor.id,
    gender:
      (life?.picture === 'man' ? 'male' : life?.picture === 'woman' ? 'female' : undefined) ??
      genderOfName(actor.name) ??
      (portrait ? (portrait === 'men' ? 'male' : 'female') : undefined) ??
      (/\b(she\/her|mum|mom|mother of|wife)\b/.test(about)
        ? 'female'
        : /\b(he\/him|dad|father of|husband)\b/.test(about)
          ? 'male'
          : either(actor.id)),
    age: actor.age,
    accents: accentsOf(actor.location, actor.name)
  };
}

/** Somebody known by a first name at most: who takes the call at a company this time. */
export function agentSpeaker(seed: string, name = '', place?: string): Speaker {
  return {
    seed,
    gender: genderOfName(name) ?? either(seed),
    age: 24 + (hash(`age:${seed}`) % 32),
    accents: accentsOf(place, name)
  };
}

/** 'Hi, this is Dana with Chase.' → 'Dana' */
export const nameSaid = (text: string): string | undefined =>
  /\b(?:this is|my name is|my name's|i'm|you're speaking (?:to|with)|speaking (?:to|with))\s+([A-Z][\p{L}'-]{1,14})\b/iu
    .exec(text)?.[1]
    .replace(/^[a-z].*/, '') || undefined;

export const machineSpeaker = (seed: string): Speaker => ({
  seed: `machine:${seed}`,
  machine: true,
  gender: 'female',
  accents: ['en-US', 'en-GB']
});
