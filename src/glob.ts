/** `*` and `?` stay inside one path segment, `**` crosses segments. */
export function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === "*" && glob[i + 1] === "*") {
      const segmentStart = i === 0 || glob[i - 1] === "/";
      while (glob[i + 1] === "*") i++;
      if (segmentStart && glob[i + 1] === "/") {
        out += "(?:.*/)?"; // "**/" also matches no directory at all
        i++;
      } else {
        out += ".*";
      }
    } else if (char === "*") {
      out += "[^/]*";
    } else if (char === "?") {
      out += "[^/]";
    } else {
      out += char.replace(/[.+^${}()|[\]\\]/, "\\$&");
    }
  }
  return new RegExp(`^${out}$`);
}
