/* Which language a line is in, so that German is not read out by an English voice, and English not by a German one. */

const SCRIPTS: [string, RegExp][] = [
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['ko', /\p{Script=Hangul}/u],
  ['zh', /\p{Script=Han}/u],
  ['ru', /\p{Script=Cyrillic}/u],
  ['ar', /\p{Script=Arabic}/u],
  ['hi', /\p{Script=Devanagari}/u]
];

/** The small words nobody gets through a sentence without. Those that mean something in English as well are left out. */
const SMALL: Record<string, string> = {
  en: 'the and you is are what this that have with for your not can do how it was my we they i from just but be of to will hello hi yes please thanks who sorry okay',
  de: 'der die das und ich ist nicht sie wir ein eine mit auf für haben sind kann wie auch mir mich dir dich ja nein bitte danke guten hallo ihre ihr noch aber wer hier wird dem den im zu von es wo gut',
  es: 'el los las que de es un una por para con está estoy sí hola gracias usted pero cómo qué lo su mi se bueno buenos buenas soy muy aquí quién señor tiene puede',
  fr: 'le les des est et je vous nous une pour dans pas que qui ça oui non bonjour merci avec sur votre mon mais suis avez c’est cest allô bien tout au du très',
  it: 'il che di è sono non una per con ciao pronto grazie lei mi si come cosa questo questa ho ha del della buongiorno chi sì anche bene perché',
  nl: 'het een ik je dat niet van en met voor hallo ja nee bent hebben kan wat wie mijn uw deze goed bedankt maar ook naar zijn goedemorgen dit',
  pl: 'nie jest się na co to dzień dobry tak dziękuję proszę jestem mam pan pani czy jak ale już może kto halo o po',
  pt: 'não que é um uma para com você eu está obrigado obrigada olá sim por como meu minha isso mas bom dia alô quem os as do da seu',
  tr: 'bir ve bu için evet hayır merhaba teşekkürler ne nasıl ben sen siz değil var yok çok ama efendim kim alo iyi günler lütfen'
};
const WORDS = new Map(Object.entries(SMALL).map(([tag, words]) => [tag, new Set(words.split(' '))]));

/** 'de', 'en', …: the language of a line. When it could be either, it is `likely`. */
export function languageOf(text: string, likely = 'en'): string {
  for (const [tag, script] of SCRIPTS) if (script.test(text)) return tag;
  const words = text.toLowerCase().match(/[\p{L}’]+/gu) ?? [];
  const hits = (tag: string): number => words.filter((word) => WORDS.get(tag)?.has(word)).length;
  // People of this world speak English or what the player speaks.
  const [own, english] = [hits(likely), hits('en')];
  if (likely === 'en' || english > own) return 'en';
  return own || !english ? likely : 'en';
}
