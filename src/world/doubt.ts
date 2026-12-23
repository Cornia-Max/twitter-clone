const THING =
  '(?:proof|numbers|receipts|evidence|data|benchmarks?|evals?|sources?|citations?|stats|timings?|test results|methodology)(?! (?:code|files?|class|cent(?:er|re)s?|export|sets?|science|teams?|plan|entry|loss))';
const ASKS = [
  `^(?:any |got |a |the |your )*${THING}(?: (?:for|on|of|to|behind) [^.!?]*)?\\?`,
  `\\b(?:show|send|give|post|share|drop|publish|put)(?: (?:me|us|them|it|up|out))?(?: (?:the|your|some|any|actual|real|hard|raw|full|same|those|speed|test))* ${THING}\\b`,
  `\\bwhere(?:'s|s| is| are)(?: (?:the|your|any|all|actual|real))* ${THING}\\b`,
  `\\b(?:got|have|is there|are there)(?: (?:you|a|any|some))* ${THING}\\b[^.!?]*\\?`,
  `\\b(?:like|love|want|need|nice|have|wait|waiting|waits?) (?:to see|for)(?: (?:the|your|some|any|actual|real|hard|independent|speed|test))* ${THING}\\b`,
  `\\b${THING} (?:or it (?:did|does)n.?t happen|please|pls|plz|first|or gtfo)\\b`,
  '\\b(?:pics|screenshots?) or it (?:did|does)n.?t happen\\b',
  '\\bin writing\\b[^.!?]*(?:nice|please|pls|first|\\?|would|need|want)',
  '\\b(?:want|need|get|put|see|have)\\b[^.!?]*\\bin writing\\b',
  '\\bbelieve (?:it|that|this|them|you) when\\b',
  '\\b(?:independent|third.party|outside)(?: \\w+)? (?:tests?|evals?|benchmarks?|audits?|checks?|reviews?|numbers|results)\\b',
  '\\b(?:talk|words|promises|announcements) (?:is|are) (?:cheap|easy)\\b',
  '\\bprove it\\b'
].map((one) => new RegExp(one, 'i'));

/**
 * Somebody asks for proof, numbers, a source or something in writing, or waits to see it first: how one talks to
 * strangers. Haiku knows that nobody does that with a name everybody knows, and lets a sceptic do it now and then all the
 * same. Such a comment is left out; there are others.
 */
export const asksForProof = (text: string): boolean =>
  text
    .replace(/[’`]/g, "'")
    .split(/(?<=[.!?\n])\s+/)
    .some((sentence) => ASKS.some((one) => one.test(sentence.trim())));
