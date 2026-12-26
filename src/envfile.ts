export interface Entry {
  name: string;
  line: number;
  hasValue: boolean;
}

/** Parses dotenv syntax. Values are only checked for emptiness, never returned. */
export function parseEnvFile(text: string): Entry[] {
  const entries: Entry[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=(.*)$/.exec(lines[i]);
    if (!match) continue;
    const line = i + 1;
    const value = match[2].trim();
    const quote = /^["'`]/.exec(value)?.[0];
    let hasValue: boolean;
    if (quote) {
      hasValue = !value.startsWith(quote + quote);
      // Skip the rest of a multi-line quoted value so it is not read as more names.
      if (value.indexOf(quote, 1) === -1) {
        let end = i + 1;
        while (end < lines.length && !lines[end].includes(quote)) end++;
        if (end < lines.length) i = end;
      }
    } else {
      hasValue = value !== "" && !value.startsWith("#");
    }
    entries.push({ name: match[1], line, hasValue });
  }
  return entries;
}
