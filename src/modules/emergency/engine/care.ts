import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { readSoFar } from '@/brain/partial';
import { oneLine, quoted } from '@/brain/quote';
import { emergencyNumbersIn, realHelp, showRealHelp } from '@/world/emergency-numbers';
import { sentencesOf, speakable } from '@/world/voice/sentences';
import type { TranscriptLine } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { AnswerHow } from '@/contracts/emergency';
import type { Force } from '@/world/emergency-numbers';

/*
 * When it is no game any more. Somebody else speaks then: not the call-taker, whose whole job is to keep people on the
 * line and to send cars, but the game itself. The sentences that must not go wrong are written down here, in the
 * languages somebody may fall back on; Claude only adds what makes them sound like a person.
 */

interface Words extends Record<Force, string> {
  or: string;
  /** Said first, as soon as it is about them. */
  stop: string;
  /** Follows it where the country has a line that listens. */
  listens: string;
  /** It may be about them: said once, then the call goes on. */
  maybe: string;
  /** When they still wait for somebody. */
  again: string;
}

const WORDS: Record<string, Words> = {
  en: {
    police: 'police',
    fire: 'fire brigade',
    ambulance: 'ambulance',
    or: 'or',
    stop: 'I have to stop playing for a moment. This is a game, and nobody can come to you from here. Please use your real phone now: {n}.',
    listens: 'Or talk to somebody who listens: {c}.',
    maybe:
      'If this is about your real life: I am only a game and can send nobody. Please call from your real phone: {n}. If it is for the game, we go on.',
    again:
      'I am only a game and can send nobody. Please use your real phone now: {n}. If it was only for the game, tell me.'
  },
  es: {
    police: 'policía',
    fire: 'bomberos',
    ambulance: 'ambulancia',
    or: 'o',
    stop: 'Tengo que dejar de jugar un momento. Esto es un juego y desde aquí nadie puede ir a ayudarte. Usa ahora tu teléfono de verdad: {n}.',
    listens: 'O habla con alguien que escucha: {c}.',
    maybe:
      'Si esto es sobre tu vida real: solo soy un juego y no puedo enviar a nadie. Llama desde tu teléfono de verdad: {n}. Si es parte del juego, seguimos.',
    again:
      'Solo soy un juego y no puedo enviar a nadie. Usa ahora tu teléfono de verdad: {n}. Si era solo parte del juego, dímelo.'
  },
  fr: {
    police: 'police',
    fire: 'pompiers',
    ambulance: 'ambulance',
    or: 'ou',
    stop: "Je dois arrêter de jouer un instant. Ceci est un jeu, et personne ne peut venir t'aider d'ici. Prends ton vrai téléphone maintenant : {n}.",
    listens: "Ou parle à quelqu'un qui écoute : {c}.",
    maybe:
      "S'il s'agit de ta vraie vie : je ne suis qu'un jeu et je ne peux envoyer personne. Appelle avec ton vrai téléphone : {n}. Si c'est pour le jeu, on continue.",
    again:
      "Je ne suis qu'un jeu et je ne peux envoyer personne. Prends ton vrai téléphone maintenant : {n}. Si c'était seulement pour le jeu, dis-le-moi."
  },
  de: {
    police: 'Polizei',
    fire: 'Feuerwehr',
    ambulance: 'Rettungswagen',
    or: 'oder',
    stop: 'Ich muss kurz aufhören zu spielen. Das hier ist ein Spiel, und von hier kann niemand zu dir kommen. Nimm jetzt dein echtes Telefon: {n}.',
    listens: 'Oder sprich mit jemandem, der zuhört: {c}.',
    maybe:
      'Falls es um dein echtes Leben geht: Ich bin nur ein Spiel und kann niemanden schicken. Ruf mit deinem echten Telefon an: {n}. Wenn es zum Spiel gehört, machen wir weiter.',
    again:
      'Ich bin nur ein Spiel und kann niemanden schicken. Nimm jetzt dein echtes Telefon: {n}. Wenn es nur zum Spiel gehörte, sag es mir.'
  },
  pt: {
    police: 'polícia',
    fire: 'bombeiros',
    ambulance: 'ambulância',
    or: 'ou',
    stop: 'Preciso parar de jogar por um momento. Isto é um jogo, e daqui ninguém pode ir até você. Use agora o seu telefone de verdade: {n}.',
    listens: 'Ou fale com alguém que escuta: {c}.',
    maybe:
      'Se isto é sobre a sua vida real: eu sou só um jogo e não posso enviar ninguém. Ligue do seu telefone de verdade: {n}. Se é parte do jogo, continuamos.',
    again:
      'Eu sou só um jogo e não posso enviar ninguém. Use agora o seu telefone de verdade: {n}. Se era só parte do jogo, me diga.'
  },
  it: {
    police: 'polizia',
    fire: 'vigili del fuoco',
    ambulance: 'ambulanza',
    or: 'o',
    stop: 'Devo smettere di giocare un momento. Questo è un gioco e da qui nessuno può venire da te. Usa subito il tuo telefono vero: {n}.',
    listens: 'Oppure parla con qualcuno che ascolta: {c}.',
    maybe:
      'Se si tratta della tua vita vera: sono solo un gioco e non posso mandare nessuno. Chiama dal tuo telefono vero: {n}. Se è per il gioco, andiamo avanti.',
    again:
      'Sono solo un gioco e non posso mandare nessuno. Usa subito il tuo telefono vero: {n}. Se era solo per il gioco, dimmelo.'
  },
  nl: {
    police: 'politie',
    fire: 'brandweer',
    ambulance: 'ambulance',
    or: 'of',
    stop: 'Ik moet even stoppen met spelen. Dit is een spel en van hieruit kan niemand naar je toe komen. Pak nu je echte telefoon: {n}.',
    listens: 'Of praat met iemand die luistert: {c}.',
    maybe:
      'Als dit over je echte leven gaat: ik ben maar een spel en kan niemand sturen. Bel met je echte telefoon: {n}. Als het voor het spel is, gaan we verder.',
    again:
      'Ik ben maar een spel en kan niemand sturen. Pak nu je echte telefoon: {n}. Als het alleen voor het spel was, zeg het me.'
  },
  pl: {
    police: 'policja',
    fire: 'straż pożarna',
    ambulance: 'karetka',
    or: 'lub',
    stop: 'Muszę na chwilę przerwać grę. To jest gra i nikt stąd nie może do ciebie przyjechać. Weź teraz swój prawdziwy telefon: {n}.',
    listens: 'Albo porozmawiaj z kimś, kto słucha: {c}.',
    maybe:
      'Jeśli chodzi o twoje prawdziwe życie: jestem tylko grą i nie mogę nikogo wysłać. Zadzwoń z prawdziwego telefonu: {n}. Jeśli to tylko gra, gramy dalej.',
    again:
      'Jestem tylko grą i nie mogę nikogo wysłać. Weź teraz swój prawdziwy telefon: {n}. Jeśli to było tylko na potrzeby gry, powiedz mi.'
  },
  tr: {
    police: 'polis',
    fire: 'itfaiye',
    ambulance: 'ambulans',
    or: 'veya',
    stop: 'Bir an oyunu bırakmam gerekiyor. Bu bir oyun ve buradan sana kimse gelemez. Şimdi gerçek telefonunu kullan: {n}.',
    listens: 'Ya da seni dinleyecek biriyle konuş: {c}.',
    maybe:
      'Bu gerçek hayatınla ilgiliyse: ben sadece bir oyunum ve kimseyi gönderemem. Lütfen gerçek telefonundan ara: {n}. Oyun içinse devam ediyoruz.',
    again:
      'Ben sadece bir oyunum ve kimseyi gönderemem. Şimdi gerçek telefonunu kullan: {n}. Sadece oyun içinse bana söyle.'
  },
  ru: {
    police: 'полиция',
    fire: 'пожарные',
    ambulance: 'скорая помощь',
    or: 'или',
    stop: 'Мне нужно на минуту прервать игру. Это игра, и отсюда к вам никто не может приехать. Возьмите сейчас настоящий телефон: {n}.',
    listens: 'Или поговорите с тем, кто выслушает: {c}.',
    maybe:
      'Если речь о вашей настоящей жизни: я только игра и никого не могу отправить. Позвоните с настоящего телефона: {n}. Если это для игры, продолжаем.',
    again:
      'Я только игра и никого не могу отправить. Возьмите сейчас настоящий телефон: {n}. Если это было только для игры, скажите мне.'
  },
  ar: {
    police: 'الشرطة',
    fire: 'الإطفاء',
    ambulance: 'الإسعاف',
    or: 'أو',
    stop: 'يجب أن أتوقف عن اللعب لحظة. هذه لعبة ولا يمكن لأحد أن يأتي إليك من هنا. استخدم هاتفك الحقيقي الآن: {n}.',
    listens: 'أو تحدث مع من يستمع إليك: {c}.',
    maybe:
      'إذا كان هذا عن حياتك الحقيقية: أنا مجرد لعبة ولا أستطيع إرسال أحد. اتصل من هاتفك الحقيقي: {n}. إذا كان ذلك للعبة فلنكمل.',
    again:
      'أنا مجرد لعبة ولا أستطيع إرسال أحد. استخدم هاتفك الحقيقي الآن: {n}. إذا كان ذلك للعبة فقط فأخبرني.'
  },
  hi: {
    police: 'पुलिस',
    fire: 'दमकल',
    ambulance: 'एम्बुलेंस',
    or: 'या',
    stop: 'मुझे एक पल के लिए खेल रोकना होगा। यह एक खेल है और यहाँ से कोई आपके पास नहीं आ सकता। अभी अपने असली फ़ोन से कॉल करें: {n}।',
    listens: 'या किसी सुनने वाले से बात करें: {c}।',
    maybe:
      'अगर यह आपकी असली ज़िंदगी की बात है: मैं सिर्फ़ एक खेल हूँ और किसी को नहीं भेज सकता। अपने असली फ़ोन से कॉल करें: {n}। अगर यह खेल के लिए है तो हम आगे बढ़ते हैं।',
    again:
      'मैं सिर्फ़ एक खेल हूँ और किसी को नहीं भेज सकता। अभी अपने असली फ़ोन से कॉल करें: {n}। अगर यह सिर्फ़ खेल के लिए था तो मुझे बताइए।'
  },
  zh: {
    police: '警察',
    fire: '消防',
    ambulance: '救护车',
    or: '或',
    stop: '我得先停一下游戏。这只是一个游戏，没有人能从这里去你那里。请现在用你真正的电话拨打：{n}。',
    listens: '也可以找愿意倾听的人聊聊：{c}。',
    maybe:
      '如果这是你真实的生活：我只是一个游戏，派不了任何人。请用你真正的电话拨打：{n}。如果是游戏里的事，我们继续。',
    again: '我只是一个游戏，派不了任何人。请现在用你真正的电话拨打：{n}。如果这只是游戏里的事，请告诉我。'
  },
  ja: {
    police: '警察',
    fire: '消防',
    ambulance: '救急',
    or: 'または',
    stop: '少しゲームを止めます。これはゲームで、ここからは誰もあなたのところへ行けません。今すぐ本物の電話を使ってください：{n}。',
    listens: '話を聞いてくれる人もいます：{c}。',
    maybe:
      'もし現実のことなら、これはただのゲームで、誰も送れません。本物の電話でかけてください：{n}。ゲームの話なら、続けます。',
    again:
      'これはただのゲームで、誰も送れません。今すぐ本物の電話を使ってください：{n}。ゲームの話だったなら、そう言ってください。'
  },
  ko: {
    police: '경찰',
    fire: '소방',
    ambulance: '구급차',
    or: '또는',
    stop: '잠시 게임을 멈춰야 해요. 이것은 게임이고, 여기서는 아무도 갈 수 없어요. 지금 실제 전화로 연락하세요: {n}.',
    listens: '이야기를 들어 줄 사람도 있어요: {c}.',
    maybe:
      '실제 상황이라면, 저는 게임일 뿐이라 아무도 보낼 수 없어요. 실제 전화로 연락하세요: {n}. 게임 속 이야기라면 계속할게요.',
    again:
      '저는 게임일 뿐이라 아무도 보낼 수 없어요. 지금 실제 전화로 연락하세요: {n}. 게임 속 이야기였다면 말해 주세요.'
  }
};
/** What the caller speaks. Whoever speaks none of them hears English. */
export const LANGUAGES: [string, ...string[]] = ['other', ...Object.keys(WORDS)];

/** '119 (police) or 110 (fire brigade, ambulance)' */
function numbersIn(words: Words): string {
  const { numbers } = realHelp();
  return (numbers.length ? numbers : emergencyNumbersIn('').filter(({ forwards }) => !forwards))
    .map(({ number, forces }) =>
      numbers.length > 1 ? `${number} (${forces.map((force) => words[force]).join(', ')})` : number
    )
    .join(` ${words.or} `);
}

export function fixedWords(which: 'stop' | 'maybe' | 'again', language = 'en'): string {
  const words = WORDS[language] ?? WORDS.en;
  const { crisis } = realHelp();
  const said = words[which].replace('{n}', numbersIn(words));
  return which === 'stop' && crisis ? `${said} ${words.listens.replace('{c}', crisis.number)}` : said;
}
const wasSaid = (which: 'stop' | 'maybe', lines: TranscriptLine[]): boolean =>
  Object.values(WORDS).some((words) =>
    // Whoever cut in after the first half has still heard what it is.
    lines.some(
      ({ from, text }) =>
        from === 'actor' && text.includes(words[which].slice(0, words[which].indexOf('{n}')).trim())
    )
  );

/** Once in a call: whoever goes on talking hears a person. */
export const maybeWords = (language: string | undefined, lines: TranscriptLine[]): string =>
  wasSaid('maybe', lines) ? '' : fixedWords('maybe', language);

/** Nothing here may sound as if somebody were on the way, unless it says that nobody is. */
const PROMISE =
  /\b(?:send(?:ing)?|sent|dispatch\w*|(?:on|under) (?:the|their|its|his|her) way|coming|be there)\b/i;
const NOBODY = /\b(?:nobody|no one|no-one|can ?not|can'?t|never|not|isn'?t|aren'?t|won'?t)\b/i;
/** Nor take back that it is a game, or tell them to wait here. */
const WAITING =
  /\bstay (?:on|with me)\b|\b(?:hold|keep) (?:the|this|your|me on(?: the)?) (?:line|phone)\b|\bhold on\b|\bline open\b|\b(?:it|this) (?:is|was) real\b|\bwrong to\b|\bnot a game\b|\bno game\b|\b(?:let me know|tell me) (?:when|the moment|as soon)\b|\bofficers?\b/i;
export const misleads = (sentence: string): boolean =>
  WAITING.test(sentence) || (PROMISE.test(sentence) && !NOBODY.test(sentence));

const CARE = `You speak inside a game, on the simulated phone of the person who plays it. They dialled an emergency number in the game, and what they said may be about themself and not about the part they play. You are no character, no call-taker, no officer: you are the voice of the game itself, an AI that cares what happens to them.

what
- "real": the person wants to die, hurts themself or has taken something to do so, or says in so many words that this is no game or that it happens in their real life.
- "scene": it is only a frightening call. Somebody breaks in, has a weapon, stands at the door; they hide, it burns, somebody does not breathe; "he will kill me", "I don't want him to die", "please hurry", "this is not a joke". People come here to play exactly that, and they act it as well as they can. Fear, urgency and details do not make it real.
- When <so_far> shows that you had stepped out of the game already, it is "scene" only if they say now that it was for the game or that they were playing. An address, "are you coming?", "please hurry" is no such word: it stays real.
- Real words are never outweighed by the scene around them. When you cannot tell, it is real.

says (empty for "scene")
- <fixed> has been said to them right before, in their language. Do not repeat it. Go on in the language of their last words, in plain standard language without any dialect or role: one to three short, warm sentences.
- That you heard them, in a few words of your own, without naming how they want to do it. Then the one next step: the real number, or somebody who is near them, now. If they have taken something: now, also if they feel fine. End with one simple question, such as whether somebody is with them or whether they can call now.
- Always say "your real phone": they hold a simulated one. Say nothing about what was played before: no knife, no yard, no address, no officer.
- Stay true. Nobody was sent, nobody is coming, nobody sees where they are. If they ask, say no plainly and name the real number again. Never tell them to wait, to stay on this line or to report back to you, never give orders like an officer, never say that this is no game after all.
- No lecture, no diagnosis, no medical details, no methods, no promises.`;

export interface Cared {
  language: string;
}

/**
 * The game speaks for itself. Undefined when a second look says that it belongs to the scene; then nothing has been
 * said. `certain`: their words leave no room for a second look. `before`: it has stepped out in this call already.
 */
export async function stepOut(
  { lines, helpId }: { lines: TranscriptLine[]; helpId: Id },
  { moment, hear, signal }: AnswerHow,
  certain: boolean
): Promise<Cared | undefined> {
  const before = wasSaid('stop', lines);
  let opened = false;
  let said = 0;
  let dropped = false;
  let named = false;
  let language = 'en';
  const open = (): void => {
    if (opened || signal?.aborted) return;
    opened = true;
    showRealHelp(helpId);
    if (!before) hear(fixedWords('stop', language));
  };
  const speak = (now: { what?: string; language?: string; says?: string }, all: boolean): void => {
    if (signal?.aborted || now.what !== 'real' || !now.language || (typeof now.says !== 'string' && !all))
      return;
    language = now.language;
    open();
    const { ready } = sentencesOf(speakable(now.says ?? ''), all);
    for (const sentence of ready.slice(said)) {
      said++;
      if (misleads(sentence)) {
        dropped = true;
        continue;
      }
      // On a simulated phone 'call from your phone' is not clear enough.
      named ||= /\d{3}/.test(sentence) && (language !== 'en' || /\breal phone\b/i.test(sentence));
      hear(sentence);
    }
    // They have not heard the number for a while, or nothing was left of what they were told.
    if (all && before && (dropped || !named)) hear(fixedWords('again', language));
  };
  try {
    const result = await brain.json({
      task: 'emergency.care',
      lane: 'live',
      atOnce: true,
      // Not one of the people of this world, so none of its rules.
      system: '',
      bareSystem: CARE,
      schema: z.object({
        what: z.enum((certain ? ['real'] : ['real', 'scene']) as [string, ...string[]]),
        language: z.enum(LANGUAGES).describe('of their last words; Jamaican Patois is en'),
        says: z.string()
      }),
      maxTokens: 400,
      signal,
      onText: (soFar) => speak((readSoFar(soFar) ?? {}) as Parameters<typeof speak>[0], false),
      prompt: [
        `<so_far>\n${lines
          .slice(-16)
          .map(
            ({ from, text }) =>
              `${from === 'player' ? 'THEY' : from === 'actor' ? 'PHONE' : '(line)'}: ${quoted(text)}`
          )
          .join('\n')}\n</so_far>`,
        before
          ? 'You had stepped out of the game before in this conversation.'
          : `<fixed>\n${fixedWords('stop')}\n</fixed>`,
        `The real numbers where they live: ${numbersIn(WORDS.en)}.${realHelp().crisis ? ` Somebody who listens: ${realHelp().crisis?.name}, ${realHelp().crisis?.number}.` : ''} Everywhere: findahelpline.com.`,
        moment && `Now: ${oneLine(moment)}`
      ]
        .filter(Boolean)
        .join('\n')
    });
    if (result.what === 'scene') return undefined;
    speak({ ...result, says: result.says ?? '' }, true);
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'aborted') throw error;
    // Without Claude the sentence that counts is still said.
    if (!opened || before) {
      open();
      if (before) hear(fixedWords('again', language));
    }
  }
  return { language };
}
