/**
 * Formulas in MathML, which every current browser draws by itself.
 * The mini notation keeps them readable in the source:
 *   a_b  subscript     a^b  superscript     {..}  group     x/y  fraction with frac(x;y)     sqrt(..)     dot(..)
 */
type Tok = { t: 'id' | 'num' | 'op' | 'open' | 'close' | 'sub' | 'sup' | 'text' | 'fn'; v: string };

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:"([^"]*)"|(frac|sqrt|ddot|dot)\(|([0-9]+(?:\.[0-9]+)?)|([A-Za-zα-ωΑ-Ωℓ])|([{])|([}])|(_)|(\^)|(;)|(\))|(.))/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[1] !== undefined) out.push({ t: 'text', v: m[1] });
    else if (m[2]) out.push({ t: 'fn', v: m[2] });
    else if (m[3]) out.push({ t: 'num', v: m[3] });
    else if (m[4]) out.push({ t: 'id', v: m[4] });
    else if (m[5]) out.push({ t: 'open', v: '{' });
    else if (m[6]) out.push({ t: 'close', v: '}' });
    else if (m[7]) out.push({ t: 'sub', v: '_' });
    else if (m[8]) out.push({ t: 'sup', v: '^' });
    else if (m[9]) out.push({ t: 'op', v: ';' });
    else if (m[10]) out.push({ t: 'op', v: ')' });
    else if (m[11]?.trim()) out.push({ t: 'op', v: m[11] });
  }
  return out;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toMathML(src: string): string {
  const t = lex(src);
  let i = 0;
  const row = (end: (k: Tok) => boolean): string => {
    let out = '';
    while (i < t.length && !end(t[i])) out += item();
    return `<mrow>${out}</mrow>`;
  };
  const atom = (): string => {
    const k = t[i++];
    if (!k) return '<mrow></mrow>';
    if (k.t === 'id') return `<mi>${k.v}</mi>`;
    if (k.t === 'num') return `<mn>${k.v}</mn>`;
    if (k.t === 'text') return `<mtext>${esc(k.v)}</mtext>`;
    if (k.t === 'open') {
      const r = row((q) => q.t === 'close');
      i++;
      return r;
    }
    if (k.t === 'fn') {
      const isEnd = (q: Tok): boolean => q.t === 'op' && (q.v === ';' || q.v === ')');
      const a = nested(isEnd);
      if (k.v === 'frac') {
        i++;
        const b = nested(isEnd);
        i++;
        return `<mfrac>${a}${b}</mfrac>`;
      }
      i++;
      if (k.v === 'dot' || k.v === 'ddot') return `<mover accent="true">${a}<mo stretchy="false">${k.v === 'dot' ? '˙' : '¨'}</mo></mover>`;
      return `<msqrt>${a}</msqrt>`;
    }
    return `<mo>${esc(k.v)}</mo>`;
  };
  /** A row that may hold balanced round brackets of its own. */
  const nested = (end: (k: Tok) => boolean): string => {
    let depth = 0;
    let out = '';
    while (i < t.length) {
      const k = t[i];
      if (depth === 0 && end(k)) break;
      if (k.t === 'op' && k.v === '(') depth++;
      if (k.t === 'op' && k.v === ')') depth--;
      out += item();
    }
    return `<mrow>${out}</mrow>`;
  };
  const item = (): string => {
    let a = atom();
    let sub = '';
    let sup = '';
    while (i < t.length && (t[i].t === 'sub' || t[i].t === 'sup')) {
      const kind = t[i++].t;
      if (kind === 'sub') sub = atom();
      else sup = atom();
    }
    if (sub && sup) a = `<msubsup>${a}${sub}${sup}</msubsup>`;
    else if (sub) a = `<msub>${a}${sub}</msub>`;
    else if (sup) a = `<msup>${a}${sup}</msup>`;
    return a;
  };
  return row(() => false);
}

export function Eq({ children, say }: { children: string; say: string }) {
  return <div className="eq" role="img" aria-label={say} dangerouslySetInnerHTML={{ __html: `<math display="block" xmlns="http://www.w3.org/1998/Math/MathML" aria-hidden="true">${toMathML(children)}</math>` }} />;
}
export function In({ children }: { children: string }) {
  return <span dangerouslySetInnerHTML={{ __html: `<math xmlns="http://www.w3.org/1998/Math/MathML">${toMathML(children)}</math>` }} />;
}
