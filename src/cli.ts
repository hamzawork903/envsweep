#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { run, type Options, type Result, type Variable } from "./index";

const HELP = `Usage: envsweep [options]

Finds env vars your code reads that are missing from your example env file, and the reverse.

  --dir <path>       project to scan (default: current directory)
  --example <file>   example file, relative to --dir
  --env-file <file>  real env file, relative to --dir (default: .env if present)
  --check-env        also count variables set in the current environment
  --ignore <list>    comma-separated names (CI_*) or file globs (test/**); repeatable
  --no-default-ignores
                     also report platform variables such as VERCEL_ENV or NODE_ENV
  --fix              add missing names, without values, to the example file
  --json             print JSON
  --no-color         plain output
  -h, --help         show this help
  -v, --version      show the version

Exit codes: 0 no drift, 1 drift, 2 error.`;

interface Args extends Options {
  json?: boolean;
  noColor?: boolean;
  help?: boolean;
  version?: boolean;
}

const VALUE_FLAGS = new Set(["--dir", "--example", "--env-file", "--ignore"]);

function parseArgs(argv: string[]): Args {
  const args: Args = { ignore: [] };
  for (let i = 0; i < argv.length; i++) {
    const [, flag, inline] = /^([^=]*)(?:=(.*))?$/s.exec(argv[i])!;
    if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? argv[++i];
      if (!value || (inline === undefined && value.startsWith("--"))) {
        throw new Error(`${flag} needs a value`);
      }
      if (flag === "--dir") args.dir = value;
      else if (flag === "--example") args.example = value;
      else if (flag === "--env-file") args.envFile = value;
      else args.ignore!.push(...value.split(",").map((item) => item.trim()).filter(Boolean));
      continue;
    }
    if (inline !== undefined) throw new Error(`unknown option: ${argv[i]}`);
    if (flag === "--check-env") args.checkEnv = true;
    else if (flag === "--fix") args.fix = true;
    else if (flag === "--no-default-ignores") args.defaultIgnores = false;
    else if (flag === "--json") args.json = true;
    else if (flag === "--no-color") args.noColor = true;
    else if (flag === "--help" || flag === "-h") args.help = true;
    else if (flag === "--version" || flag === "-v") args.version = true;
    else throw new Error(`unknown option: ${argv[i]}`);
  }
  return args;
}

function format(result: Result, color: boolean): string {
  const paint = (code: number, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const lines: string[] = [];
  const section = (title: string, code: number, variables: Variable[]) => {
    if (!variables.length) return;
    lines.push(paint(code, `${title} (${variables.length}):`));
    for (const { name, locations } of variables) {
      const where = locations.map((l) => `${l.file}:${l.line}`).join(", ");
      lines.push(`  ${paint(1, name)}  ${paint(2, where)}`);
    }
  };

  const example = result.exampleFiles.join(", ");
  if (result.fixed.length) lines.push(`Added to ${example}: ${result.fixed.join(", ")}`);
  section(`Missing from ${example || "example file"}`, 31, result.missing);
  section(`Unused (in ${example}, never read)`, 33, result.unused);
  const sources = [result.envFile, result.checkedEnv ? "environment" : null].filter(Boolean);
  section(`Not set in ${sources.join(" or ")}`, 31, result.unset);
  if (!example && result.missing.length) {
    lines.push("No example file found. Run with --fix to create one.");
  }
  if (result.ok) lines.push(paint(32, `No env drift (${result.filesScanned} files scanned).`));
  const note = ignoredNote(result.ignored);
  if (note) lines.push(paint(2, note));
  return lines.join("\n");
}

/** One line with counts only, or "" when nothing was ignored. */
function ignoredNote({ platform, user }: Result["ignored"]): string {
  const parts: string[] = [];
  if (platform.length) {
    const [noun, pronoun] = platform.length === 1 ? ["variable", "it"] : ["variables", "them"];
    parts.push(`${platform.length} platform ${noun} (use --no-default-ignores to show ${pronoun})`);
  }
  if (user.length) {
    parts.push(`${user.length} ${user.length === 1 ? "variable" : "variables"} from your ignore list`);
  }
  return parts.length ? `Ignored ${parts.join(" and ")}` : "";
}

function main(argv: string[]): number {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    const manifest = path.join(__dirname, "..", "package.json");
    console.log(JSON.parse(fs.readFileSync(manifest, "utf8")).version);
    return 0;
  }
  const result = run(args);
  const color = !args.noColor && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
  console.log(args.json ? JSON.stringify(result, null, 2) : format(result, color));
  return result.ok ? 0 : 1;
}

// exitCode rather than exit(), so piped output is never cut off.
try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`envsweep: ${(error as Error).message}`);
  process.exitCode = 2;
}
