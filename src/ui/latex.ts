/** LaTeX as people write it in READMEs and notebooks → MathML, which every current browser sets by itself. */
export interface MathNode {
  tag: string;
  attributes?: Record<string, string>;
  children: MathNode[] | string;
}

const node = (tag: string, children: MathNode[] | string, attributes?: Record<string, string>): MathNode => ({
  tag,
  children,
  attributes
});
const thin = (): MathNode => node('mspace', [], { width: '0.167em' });
const row = (children: MathNode[]): MathNode =>
  children.length === 1 ? children[0] : node('mrow', children);
const pairs = (text: string): [string, string][] =>
  text
    .trim()
    .split(/\s+/)
    .map((pair): [string, string] => {
      const colon = pair.indexOf(':', 1);
      return [pair.slice(0, colon), pair.slice(colon + 1)];
    });

const LETTERS = new Map(
  pairs(
    'alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π varpi:ϖ rho:ρ varrho:ϱ sigma:σ varsigma:ς tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω ell:ℓ hbar:ℏ imath:ı jmath:ȷ infty:∞ partial:∂ nabla:∇ emptyset:∅ varnothing:∅ aleph:ℵ Re:ℜ Im:ℑ wp:℘ top:⊤ bot:⊥ angle:∠ triangle:△ square:□ checkmark:✓ dagger:† ddagger:‡ degree:° prime:′'
  )
);
const SIGNS = new Map(
  pairs(
    'times:× cdot:⋅ div:÷ pm:± mp:∓ ast:∗ star:⋆ circ:∘ bullet:• oplus:⊕ ominus:⊖ otimes:⊗ odot:⊙ cup:∪ cap:∩ setminus:∖ wedge:∧ land:∧ vee:∨ lor:∨ neg:¬ lnot:¬ leq:≤ le:≤ geq:≥ ge:≥ neq:≠ ne:≠ ll:≪ gg:≫ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ in:∈ notin:∉ ni:∋ subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ prec:≺ succ:≻ preceq:⪯ succeq:⪰ perp:⊥ parallel:∥ mid:∣ vdash:⊢ models:⊨ to:→ rightarrow:→ leftarrow:← gets:← leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ implies:⟹ iff:⟺ longrightarrow:⟶ longleftarrow:⟵ mapsto:↦ hookrightarrow:↪ uparrow:↑ downarrow:↓ rightharpoonup:⇀ forall:∀ exists:∃ nexists:∄ therefore:∴ because:∵ ldots:… dots:… cdots:⋯ vdots:⋮ ddots:⋱ colon:: triangleq:≜ coloneqq:≔ lbrace:{ rbrace:} langle:⟨ rangle:⟩ lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ lvert:| rvert:| lVert:‖ rVert:‖ vert:| Vert:‖ backslash:\\ lbrack:[ rbrack:] amalg:⨿ bowtie:⋈'
  )
);
/** Their limits stand above and below in a formula of its own line. */
const BIG = new Map(
  pairs('sum:∑ prod:∏ coprod:∐ bigcup:⋃ bigcap:⋂ bigoplus:⨁ bigotimes:⨂ bigvee:⋁ bigwedge:⋀ bigsqcup:⨆')
);
const INTEGRALS = new Map(pairs('int:∫ iint:∬ iiint:∭ oint:∮'));
const NAMES =
  /^(log|ln|lg|exp|sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|det|dim|ker|deg|gcd|hom|arg|Pr)$/;
const LIMITS = /^(lim|max|min|sup|inf|limsup|liminf|argmax|argmin)$/;
const isFunction = (command: string): boolean =>
  NAMES.test(command) || LIMITS.test(command) || command.startsWith('operatorname');
const SPACES = new Map(
  pairs(
    ',:0.167em ::0.222em >:0.222em ;:0.278em !:-0.167em quad:1em qquad:2em enspace:0.5em thinspace:0.167em'
  )
);
const ACCENTS = new Map(
  pairs(
    'hat:^ widehat:^ bar:‾ overline:‾ tilde:~ widetilde:~ vec:→ overrightarrow:→ dot:˙ ddot:¨ check:ˇ breve:˘ mathring:˚'
  )
);
/** First letters of the alphabets Unicode keeps for mathematics: capitals, small letters, digits. */
const ALPHABETS: Record<string, [number, number, number?]> = {
  mathbf: [0x1d400, 0x1d41a, 0x1d7ce],
  boldsymbol: [0x1d468, 0x1d482, 0x1d7ce],
  mathcal: [0x1d49c, 0x1d4b6],
  mathfrak: [0x1d504, 0x1d51e],
  mathbb: [0x1d538, 0x1d552, 0x1d7d8],
  mathsf: [0x1d5a0, 0x1d5ba, 0x1d7e2],
  mathtt: [0x1d670, 0x1d68a, 0x1d7f6]
};
const ALIASES: Record<string, string> = {
  bm: 'boldsymbol',
  bf: 'mathbf',
  mathscr: 'mathcal',
  cal: 'mathcal'
};
/** Letters that had a place in Unicode before those alphabets came. */
const EARLIER = new Map(
  pairs(
    'mathbbC:ℂ mathbbH:ℍ mathbbN:ℕ mathbbP:ℙ mathbbQ:ℚ mathbbR:ℝ mathbbZ:ℤ mathcalB:ℬ mathcalE:ℰ mathcalF:ℱ mathcalH:ℋ mathcalI:ℐ mathcalL:ℒ mathcalM:ℳ mathcalR:ℛ mathcale:ℯ mathcalg:ℊ mathcalo:ℴ mathfrakC:ℭ mathfrakH:ℌ mathfrakI:ℑ mathfrakR:ℜ mathfrakZ:ℨ'
  )
);
const FENCES: Record<string, [string, string]> = {
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  Bmatrix: ['{', '}'],
  vmatrix: ['|', '|'],
  Vmatrix: ['‖', '‖'],
  cases: ['{', '']
};

function styled(style: string, char: string): string {
  const alphabet = ALPHABETS[style];
  const earlier = EARLIER.get(style + char);
  if (!alphabet || earlier) return earlier ?? char;
  const code = char.charCodeAt(0);
  const [capital, small, digit] = alphabet;
  if (/[A-Z]/.test(char)) return String.fromCodePoint(capital + code - 65);
  if (/[a-z]/.test(char)) return String.fromCodePoint(small + code - 97);
  return /\d/.test(char) && digit ? String.fromCodePoint(digit + code - 48) : char;
}

/** A command without its backslash, a character, or a run of spaces. */
type Token = { command: string } | { char: string };
const tokens = (text: string): Token[] =>
  [
    ...text.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\([a-zA-Z]+\*?|[^])|(\d+(?:\.\d+)?)|(\s+)|([^])/gu)
  ].map(([, command, number, space, char]) =>
    command !== undefined ? { command } : { char: number ?? (space ? ' ' : char) }
  );

class Reader {
  private at = 0;
  constructor(
    private readonly list: Token[],
    private readonly display: boolean
  ) {}

  private peek(): Token | undefined {
    return this.list[this.at];
  }
  private isChar(char: string): boolean {
    const next = this.peek();
    return !!next && 'char' in next && next.char === char;
  }
  private skip(): void {
    while (this.isChar(' ')) this.at++;
  }

  /** What stands in braces, as it is written. */
  private raw(open = '{', close = '}'): string {
    this.skip();
    if (!this.isChar(open)) {
      const next = this.list[this.at++];
      return next ? ('char' in next ? next.char : `\\${next.command}`) : '';
    }
    this.at++;
    let depth = 1;
    let out = '';
    for (let next = this.peek(); next; next = this.peek()) {
      this.at++;
      if ('char' in next) {
        if (next.char === open) depth++;
        if (next.char === close && !--depth) break;
        out += next.char;
      } else out += /^[a-zA-Z]/.test(next.command) ? `\\${next.command}` : next.command;
    }
    return out;
  }

  /** One argument: a group or the next single thing. */
  private argument(style: string): MathNode {
    this.skip();
    if (!this.isChar('{')) return this.atom(style) ?? node('mrow', []);
    this.at++;
    return row(this.until((next) => 'char' in next && next.char === '}', style));
  }

  /** Reads up to where `end` says stop, and takes that token as well. */
  until(end: (token: Token) => boolean, style: string): MathNode[] {
    const out: MathNode[] = [];
    let current = style;
    for (let next = this.peek(); next; next = this.peek()) {
      if (end(next)) {
        this.at++;
        break;
      }
      if ('command' in next && (next.command === 'bf' || next.command === 'cal')) {
        this.at++;
        current = ALIASES[next.command];
        continue;
      }
      const one = this.scripted(current);
      if (!one) continue;
      // Names of functions keep a little distance from letters and numbers, not from brackets.
      const named = 'command' in next && isFunction(next.command);
      if (named && out.length && !/^m(o|space)$/.test(out[out.length - 1].tag)) out.push(thin());
      out.push(one);
      this.skip();
      const after = this.peek();
      if (
        named &&
        after &&
        ('command' in after ? after.command !== 'left' : !/[()[\]{},.}&]/.test(after.char))
      )
        out.push(thin());
    }
    return out;
  }

  /** Something with what is written above and below it. */
  private scripted(style: string): MathNode | null {
    const start = this.peek();
    let base = this.atom(style);
    if (!base) return null;
    const command = start && 'command' in start ? start.command : '';
    let stacked = this.display && (BIG.has(command) || LIMITS.test(command) || command === 'operatorname*');
    let under: MathNode | undefined;
    let over: MathNode | undefined;
    for (;;) {
      this.skip();
      const next = this.peek();
      if (!next) break;
      if ('command' in next && /^(no)?limits$/.test(next.command)) {
        stacked = next.command === 'limits';
        this.at++;
      } else if ('char' in next && next.char === '_' && !under) {
        this.at++;
        under = this.argument(style);
      } else if ('char' in next && next.char === '^' && !over) {
        this.at++;
        over = this.argument(style);
      } else if ('char' in next && next.char === "'") {
        let primes = '';
        while (this.isChar("'")) {
          primes += '′';
          this.at++;
        }
        const mark = node('mo', primes, { stretchy: 'false' });
        if (over) base = node('msup', [base, mark]);
        else over = mark;
      } else break;
    }
    if (/^(over|under)brace$/.test(command)) stacked = true;
    if (under && over) return node(stacked ? 'munderover' : 'msubsup', [base, under, over]);
    if (under) return node(stacked ? 'munder' : 'msub', [base, under]);
    if (over) return node(stacked ? 'mover' : 'msup', [base, over]);
    return base;
  }

  private delimiter(): string {
    this.skip();
    const next = this.list[this.at++];
    if (!next) return '';
    if ('char' in next) return next.char === '.' ? '' : next.char;
    return next.command === '|' ? '‖' : (SIGNS.get(next.command) ?? next.command);
  }

  private atom(style: string): MathNode | null {
    const next = this.list[this.at++];
    if (!next) return null;
    if ('command' in next) return this.command(next.command, style);
    const { char } = next;
    if (char === ' ') return null;
    if (char === '~') return node('mspace', [], { width: '0.333em' });
    if (char === '{') return row(this.until((end) => 'char' in end && end.char === '}', style));
    if (char === '}' || char === '&') return null;
    if (/^\d/.test(char)) return node('mn', [...char].map((digit) => styled(style, digit)).join(''));
    if (/\p{L}/u.test(char))
      return style === 'mathrm'
        ? node('mi', char, { mathvariant: 'normal' })
        : node('mi', styled(style, char));
    if (/[()[\]|]/.test(char)) return node('mo', char, { stretchy: 'false' });
    return node('mo', char === '-' ? '−' : char === '*' ? '∗' : char);
  }

  private command(name: string, style: string): MathNode | null {
    const letter = LETTERS.get(name);
    if (letter) return node('mi', letter, /^[A-Z]/.test(name) ? { mathvariant: 'normal' } : undefined);
    const sign = SIGNS.get(name);
    if (sign) return node('mo', sign, /^[|‖⟨⟩⌊⌋⌈⌉{}[\]]$/.test(sign) ? { stretchy: 'false' } : undefined);
    const big = BIG.get(name) ?? INTEGRALS.get(name);
    if (big) return node('mo', big, { largeop: this.display ? 'true' : 'false' });
    const space = SPACES.get(name);
    if (space) return node('mspace', [], { width: space });
    if (name === ' ') return node('mspace', [], { width: '0.333em' });
    if (NAMES.test(name) || LIMITS.test(name))
      return node('mi', name.replace(/^(arg|lim)(?=max|min|sup|inf)/, '$1 '), { mathvariant: 'normal' });
    const accent = ACCENTS.get(name);
    if (accent) {
      const wide = /^(wide|over)/.test(name);
      const over = node('mo', accent, { stretchy: String(wide) });
      return node('mover', [this.argument(style), over], { accent: 'true' });
    }
    const alphabet = ALIASES[name] ?? name;
    if (alphabet in ALPHABETS) return this.argument(alphabet);
    switch (name) {
      case 'frac':
      case 'dfrac':
      case 'tfrac':
      case 'cfrac':
        return node('mfrac', [this.argument(style), this.argument(style)]);
      case 'binom':
        return node('mrow', [
          node('mo', '('),
          node('mfrac', [this.argument(style), this.argument(style)], { linethickness: '0' }),
          node('mo', ')')
        ]);
      case 'sqrt': {
        this.skip();
        const root = this.isChar('[') ? parse(this.raw('[', ']'), false) : null;
        const inside = this.argument(style);
        return root ? node('mroot', [inside, root]) : node('msqrt', [inside]);
      }
      case 'text':
      case 'textrm':
      case 'textit':
      case 'textbf':
      case 'texttt':
      case 'mbox':
        return node('mtext', this.raw().replace(/^ | $/g, '\u00a0'), {
          class: name
        });
      case 'mathrm':
      case 'mathit':
      case 'operatorname':
      case 'operatorname*': {
        const words = this.raw();
        return /^[\w\s\\,-]+$/.test(words)
          ? node('mi', words.replace(/\\[,;: ]?/g, ' '), {
              mathvariant: name === 'mathit' ? 'italic' : 'normal'
            })
          : parse(words, false, 'mathrm');
      }
      case 'left':
      case 'right': {
        if (name === 'right') {
          this.delimiter();
          return null;
        }
        const open = this.delimiter();
        const inside = this.until((end) => 'command' in end && end.command === 'right', style);
        return fenced(open, inside, this.delimiter());
      }
      case 'middle':
        return node('mo', this.delimiter(), { stretchy: 'true' });
      case 'overbrace':
      case 'underbrace':
        return node(name === 'overbrace' ? 'mover' : 'munder', [
          this.argument(style),
          node('mo', name === 'overbrace' ? '⏞' : '⏟', { stretchy: 'true' })
        ]);
      case 'underline':
        return node('munder', [this.argument(style), node('mo', '_', { stretchy: 'true' })]);
      case 'overset':
      case 'stackrel': {
        const above = this.argument(style);
        return node('mover', [this.argument(style), above]);
      }
      case 'underset': {
        const below = this.argument(style);
        return node('munder', [this.argument(style), below]);
      }
      case 'not': {
        const what = this.atom(style);
        return what && typeof what.children === 'string'
          ? { ...what, children: `${what.children}\u0338` }
          : what;
      }
      case 'pmod':
        return node('mrow', [
          node('mo', '('),
          node('mi', 'mod', { mathvariant: 'normal' }),
          node('mspace', [], { width: '0.333em' }),
          this.argument(style),
          node('mo', ')')
        ]);
      case 'bmod':
      case 'mod':
        return node('mo', 'mod', { lspace: '0.222em', rspace: '0.222em' });
      case 'boxed':
        return node('mrow', [this.argument(style)], { class: 'boxed' });
      case 'color':
      case 'label':
      case 'tag':
      case 'tag*':
      case 'phantom':
        this.raw();
        return null;
      case 'textcolor':
        this.raw();
        return this.argument(style);
      case 'begin':
        return this.environment(style);
      case '|':
        return node('mo', '‖', { stretchy: 'false' });
      case '\\':
      case 'newline':
      case 'displaystyle':
      case 'textstyle':
      case 'scriptstyle':
      case 'nonumber':
      case 'notag':
      case 'limits':
      case 'nolimits':
        return null;
    }
    if (/^[bB]igg?[lrm]?$/.test(name))
      return node('mo', this.delimiter(), {
        stretchy: 'true',
        minsize: name.startsWith('B') ? '1.8em' : '1.2em',
        maxsize: name.startsWith('B') ? '1.8em' : '1.2em'
      });
    // \{ \} \% \$ \_ \# \&
    if (!/^[a-zA-Z]/.test(name)) return node('mo', name, { stretchy: 'false' });
    return node('mtext', `\\${name}`);
  }

  /** Rows and cells between \begin and \end. */
  private environment(style: string): MathNode {
    const name = this.raw().replace(/\*$/, '');
    if (name === 'array') this.raw();
    const rows: MathNode[][] = [[]];
    let ended = false;
    while (!ended && this.peek()) {
      const cell = this.until((next) => {
        if ('char' in next) return next.char === '&';
        ended = next.command === 'end';
        return ended || next.command === '\\' || next.command === 'cr';
      }, style);
      const last = this.list[this.at - 1];
      rows.at(-1)?.push(node('mtd', cell));
      if (ended) this.raw();
      else if (last && 'command' in last) {
        this.skip();
        if (this.isChar('[')) this.raw('[', ']');
        rows.push([]);
      }
    }
    const filled = rows.filter((cells) => cells.some(({ children }) => children.length));
    const lines = /^(align|aligned|alignat|split|eqnarray|equation|gather|gathered)$/.test(name);
    const grid = node(
      'mtable',
      filled.map((cells) => node('mtr', cells)),
      lines
        ? { class: name.startsWith('gather') ? 'gathered' : 'aligned', displaystyle: 'true' }
        : { class: name === 'cases' ? 'cases' : 'grid' }
    );
    const [open, close] = FENCES[name] ?? ['', ''];
    return open ? fenced(open, [grid], close) : grid;
  }
}

const fenced = (open: string, inside: MathNode[], close: string): MathNode =>
  node('mrow', [
    ...(open ? [node('mo', open, { stretchy: 'true', form: 'prefix' })] : []),
    ...inside,
    ...(close ? [node('mo', close, { stretchy: 'true', form: 'postfix' })] : [])
  ]);

const parse = (text: string, display: boolean, style = ''): MathNode =>
  row(new Reader(tokens(text), display).until(() => false, style));

/** `$x^2$`, `$$…$$`, `\(…\)` or `\[…\]`, delimiters included. */
export function readLatex(source: string): MathNode {
  const display = /^(\$\$|\\\\?\[)/.test(source);
  const text = source.replace(/^(\$\$?|\\\\?[([])|(\$\$?|\\\\?[)\]])$/g, '').trim();
  // Lines without an environment around them are set one below the other.
  const whole = /\\\\/.test(text) && !/\\begin/.test(text) ? `\\begin{gathered}${text}\\end{gathered}` : text;
  return node('math', [parse(whole, display)], display ? { display: 'block' } : undefined);
}
