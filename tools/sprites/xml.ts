// A small XML parser for the Ghost_Sprite_Source, so `npm run sprites` needs no DOM. It reads
// elements, attributes, text, and comments, and rejects everything else (a DOCTYPE, CDATA,
// processing instructions, and entities other than the five XML ones and character numbers).

export interface XmlElement {
  readonly name: string;
  /** The attributes in source order. */
  readonly attributes: readonly (readonly [name: string, value: string])[];
  readonly children: readonly XmlNode[];
  /** The source line where the element starts, for error messages. */
  readonly line: number;
}

/** Text that holds more than spaces. Text made only of spaces is left out. */
export interface XmlText {
  readonly text: string;
  readonly line: number;
}

export type XmlNode = XmlElement | XmlText;

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const NAME = /[A-Za-z_][\w.:-]*/y;
const ENTITY = /&(?:#x([\dA-Fa-f]+)|#(\d+)|(\w+));|&/g;

/** Parses the text of one XML file and returns its root element. Throws with the line of the first problem. */
export function parseXml(source: string): XmlElement {
  let pos = source.startsWith('\uFEFF') ? 1 : 0;

  function lineAt(at: number): number {
    return source.slice(0, at).split('\n').length;
  }

  function fail(message: string, at = pos): never {
    throw new Error(`line ${lineAt(at)}: ${message}`);
  }

  function decode(raw: string, at: number): string {
    return raw.replace(ENTITY, (match: string, hex?: string, decimal?: string, name?: string) => {
      if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
      if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));
      const value = name === undefined ? undefined : ENTITIES[name];
      return value ?? fail(`"${match}" is not an XML entity. Write "&amp;" for "&".`, at);
    });
  }

  /** Skips spaces and returns whether there were any. */
  function skipSpace(): boolean {
    const start = pos;
    while (/\s/.test(source.charAt(pos))) pos++;
    return pos > start;
  }

  function skipComment(): void {
    const end = source.indexOf('-->', pos + 4);
    if (end < 0) fail('this comment has no end');
    if (source.slice(pos + 4, end).includes('--')) fail('a comment cannot hold "--"');
    pos = end + 3;
  }

  /** Skips spaces and comments outside the root element. */
  function skipMisc(): void {
    skipSpace();
    while (source.startsWith('<!--', pos)) {
      skipComment();
      skipSpace();
    }
  }

  function readName(): string {
    NAME.lastIndex = pos;
    const match = NAME.exec(source);
    if (match === null) fail('a name is missing here');
    pos = NAME.lastIndex;
    return match[0];
  }

  function readAttribute(element: string, attributes: [string, string][]): void {
    const start = pos;
    const name = readName();
    skipSpace();
    if (source.charAt(pos) !== '=') fail(`the attribute ${name} of <${element}> has no value`);
    pos++;
    skipSpace();
    const quote = source.charAt(pos);
    if (quote !== '"' && quote !== "'") fail(`the value of ${name} needs quote marks`);
    const end = source.indexOf(quote, pos + 1);
    if (end < 0) fail(`the value of ${name} has no closing quote mark`);
    const raw = source.slice(pos + 1, end);
    if (raw.includes('<')) fail(`the value of ${name} cannot hold "<"`);
    if (attributes.some(([other]) => other === name)) fail(`<${element}> has two ${name} attributes`, start);
    attributes.push([name, decode(raw, pos)]);
    pos = end + 1;
  }

  function readElement(): XmlElement {
    const start = pos;
    const line = lineAt(start);
    pos++; // the "<"
    const name = readName();
    const attributes: [string, string][] = [];
    for (;;) {
      const spaced = skipSpace();
      if (source.startsWith('/>', pos)) {
        pos += 2;
        return { name, attributes, children: [], line };
      }
      if (source.charAt(pos) === '>') {
        pos++;
        break;
      }
      if (!spaced) fail(`put a space before each attribute of <${name}>`);
      readAttribute(name, attributes);
    }
    const children: XmlNode[] = [];
    for (;;) {
      if (pos >= source.length) fail(`<${name}> has no closing tag`, start);
      if (source.startsWith('</', pos)) {
        pos += 2;
        const closing = readName();
        if (closing !== name) fail(`</${closing}> cannot close <${name}> from line ${line}`);
        skipSpace();
        if (source.charAt(pos) !== '>') fail(`</${closing}> needs a ">"`);
        pos++;
        return { name, attributes, children, line };
      }
      if (source.startsWith('<!--', pos)) {
        skipComment();
      } else if (source.startsWith('<!', pos) || source.startsWith('<?', pos)) {
        fail('a DOCTYPE, CDATA, or processing instruction is not supported');
      } else if (source.charAt(pos) === '<') {
        children.push(readElement());
      } else {
        const textStart = pos;
        const next = source.indexOf('<', pos);
        pos = next < 0 ? source.length : next;
        const raw = source.slice(textStart, pos);
        if (raw.trim() !== '') children.push({ text: decode(raw, textStart), line: lineAt(textStart) });
      }
    }
  }

  if (source.startsWith('<?xml', pos)) {
    const end = source.indexOf('?>', pos);
    if (end < 0) fail('the XML declaration has no end');
    pos = end + 2;
  }
  skipMisc();
  if (source.charAt(pos) !== '<' || source.startsWith('<!', pos) || source.startsWith('<?', pos)) {
    fail('the file must hold one root element');
  }
  const root = readElement();
  skipMisc();
  if (pos < source.length) fail('nothing may follow the root element');
  return root;
}
