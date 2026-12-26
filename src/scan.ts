export interface Read {
  name: string;
  line: number;
}

const CODE = 0;
const COMMENT = 1;
const STRING = 2;

/** Marks every character as code, comment or string. A light lexer, not a parser. */
function classify(source: string, markup: boolean): Uint8Array {
  const kinds = new Uint8Array(source.length);

  // Index after the closing delimiter, or -1 if it does not close on this line.
  function closeOnLine(start: number, quote: string): number {
    let inClass = false;
    for (let i = start + 1; i < source.length && source[i] !== "\n"; i++) {
      if (source[i] === "\\") i++;
      else if (quote === "/" && source[i] === "[") inClass = true;
      else if (quote === "/" && source[i] === "]") inClass = false;
      else if (source[i] === quote && !inClass) return i + 1;
    }
    return -1;
  }

  // Tells a regex literal from a division. `<`, `{` and `}` are left out on purpose (markup).
  function startsRegex(slash: number): boolean {
    let i = slash - 1;
    while (i >= 0 && (/\s/.test(source[i]) || kinds[i] === COMMENT)) i--;
    if (i < 0 || "([,;=:!&|?+-*%^~".includes(source[i])) return true;
    if (source[i] === ">") return source[i - 1] === "=";
    return /(^|[^\w$.])(return|typeof|case)$/.test(source.slice(Math.max(0, i - 7), i + 1));
  }

  function block(start: number, open: string, close: string): number {
    if (!source.startsWith(open, start)) return -1;
    const end = source.indexOf(close, start + open.length);
    return end === -1 ? -1 : end + close.length;
  }

  function code(i: number, inTemplate: boolean): number {
    let depth = 0;
    while (i < source.length) {
      const char = source[i];
      let end = -1;
      let kind = COMMENT;
      if (char === "/" && source[i + 1] === "/" && source[i - 1] !== ":") {
        const newline = source.indexOf("\n", i);
        end = newline === -1 ? source.length : newline;
      } else if (char === "/" && source[i + 1] === "*") {
        end = block(i, "/*", "*/");
      } else if (markup && char === "<") {
        end = block(i, "<!--", "-->");
      } else if ((char === '"' || char === "'") && !/\w/.test(source[i - 1] ?? "")) {
        // An apostrophe right after a letter is markup text ("don't"), not a string.
        end = closeOnLine(i, char);
        kind = STRING;
      } else if (char === "/" && source[i + 1] !== ">" && startsRegex(i)) {
        end = closeOnLine(i, "/");
        kind = STRING;
      } else if (char === "`") {
        i = template(i);
        continue;
      } else if (char === "{") {
        depth++;
      } else if (char === "}") {
        if (inTemplate && depth === 0) return i;
        depth--;
      }

      if (end === -1) {
        i++;
      } else {
        kinds.fill(kind, i, end);
        i = end;
      }
    }
    return i;
  }

  function template(i: number): number {
    let from = i;
    i++;
    while (i < source.length) {
      if (source[i] === "\\") {
        i += 2;
      } else if (source[i] === "`") {
        kinds.fill(STRING, from, i + 1);
        return i + 1;
      } else if (source[i] === "$" && source[i + 1] === "{") {
        kinds.fill(STRING, from, i + 2);
        from = code(i + 2, true);
        i = from + 1;
      } else {
        i++;
      }
    }
    kinds.fill(STRING, from);
    return source.length;
  }

  code(0, false);
  return kinds;
}

const DOT = String.raw`\s*(?:\?\.|\.)\s*`;
const BASE = `(?<![\\w$])(?<base>process${DOT}env|import${DOT}meta${DOT}env)`;
const QUOTED = "(?<quote>['\"`])(?<name>[A-Za-z_]\\w*)\\k<quote>";

const ACCESS = [
  // process.env.X and import.meta.env.X (not method calls such as process.env.hasOwnProperty())
  `${BASE}${DOT}(?<name>[A-Za-z_]\\w*)(?![\\w$]|\\s*\\()`,
  // process.env["X"]
  `${BASE}\\s*(?:\\?\\.)?\\[\\s*${QUOTED}\\s*\\]`,
  // Deno.env.get("X")
  `(?<![\\w$])Deno${DOT}env${DOT}get\\s*\\(\\s*${QUOTED}\\s*[,)]`,
];

// The end of `{ ... } = process.env`, with an optional type annotation.
const DESTRUCTURE = String.raw`\}\s*(?::[^=;{}]*)?=\s*(?<base>process\.env|import\.meta\.env)(?![\w$]|\s*(?:\?\.|\.|\[))`;

const VITE_BUILTINS = new Set(["MODE", "DEV", "PROD", "SSR", "BASE_URL"]);

/** Finds env reads in one source file. `ext` is the file extension, such as ".vue". */
export function findReads(source: string, ext = ".js"): Read[] {
  const kinds = classify(source, ext === ".vue" || ext === ".svelte");
  const found: { name: string; index: number }[] = [];

  const add = (name: string, index: number, base = "") => {
    if (base.startsWith("import") && VITE_BUILTINS.has(name)) return;
    found.push({ name, index });
  };

  for (const pattern of ACCESS) {
    for (const match of source.matchAll(new RegExp(pattern, "g"))) {
      const start = match.index!;
      if (kinds[start] !== CODE) continue;
      // Writes are not reads.
      if (/^\s*=(?![=>])/.test(source.slice(start + match[0].length))) continue;
      if (/\bdelete\s+$/.test(source.slice(Math.max(0, start - 20), start))) continue;
      add(match.groups!.name, start, match.groups!.base);
    }
  }

  for (const match of source.matchAll(new RegExp(DESTRUCTURE, "g"))) {
    const close = match.index!;
    if (kinds[close] !== CODE) continue;
    for (const [start, end] of properties(source, kinds, close)) {
      let text = "";
      for (let i = start; i < end; i++) text += kinds[i] === COMMENT ? " " : source[i];
      const key = /^(\s*)(?:(['"])([A-Za-z_]\w*)\2|([A-Za-z_]\w*))/.exec(text);
      if (key) add(key[3] ?? key[4], start + key[1].length, match.groups!.base);
    }
  }

  found.sort((a, b) => a.index - b.index);
  let line = 1;
  let position = 0;
  return found.map(({ name, index }) => {
    for (; position < index; position++) if (source[position] === "\n") line++;
    return { name, line };
  });
}

/** [start, end) of each property in the object pattern that ends at `close`. */
function properties(source: string, kinds: Uint8Array, close: number): [number, number][] {
  let open = close - 1;
  for (let depth = 0; open >= 0; open--) {
    if (kinds[open] !== CODE) continue;
    if (source[open] === "}") depth++;
    else if (source[open] === "{" && depth-- === 0) break;
  }
  if (open < 0) return [];

  const parts: [number, number][] = [];
  let start = open + 1;
  for (let i = start, depth = 0; i < close; i++) {
    if (kinds[i] !== CODE) continue;
    if ("{[(".includes(source[i])) depth++;
    else if ("}])".includes(source[i])) depth--;
    else if (source[i] === "," && depth === 0) {
      parts.push([start, i]);
      start = i + 1;
    }
  }
  parts.push([start, close]);
  return parts;
}
