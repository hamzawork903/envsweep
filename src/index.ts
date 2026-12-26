import * as fs from "node:fs";
import * as path from "node:path";
import { parseEnvFile } from "./envfile";
import { globToRegExp } from "./glob";
import { findReads } from "./scan";

export { findReads, globToRegExp, parseEnvFile };

export interface Options {
  dir?: string;
  example?: string;
  envFile?: string;
  checkEnv?: boolean;
  ignore?: string[];
  /** false also reports the variables that hosting platforms set. */
  defaultIgnores?: boolean;
  fix?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface Location {
  file: string;
  line: number;
}

export interface Variable {
  name: string;
  locations: Location[];
}

export interface Result {
  ok: boolean;
  /** Read in code, not listed in the example file. */
  missing: Variable[];
  /** Listed in the example file, never read in code. */
  unused: Variable[];
  /** Read in code, not set in the real environment. */
  unset: Variable[];
  /** Names that --fix added. */
  fixed: string[];
  /** Names left out: by the built-in platform list, or by --ignore and the config. */
  ignored: { platform: string[]; user: string[] };
  exampleFiles: string[];
  envFile: string | null;
  checkedEnv: boolean;
  filesScanned: number;
}

const EXAMPLES = [".env.example", ".env.sample", ".env.template"];
const EXTENSIONS = new Set([".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".vue", ".svelte"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".next", ".git"]);

// Set by the runtime or hosting platform, so they do not belong in an example file.
// GitHub's are listed one by one: names such as GITHUB_TOKEN or GITHUB_CLIENT_ID are often your own.
const PLATFORM = `
  NODE_ENV CI PORT
  VERCEL VERCEL_* NEXT_PUBLIC_VERCEL_*
  NETLIFY CONTEXT
  RENDER RAILWAY_* FLY_APP_NAME
  GITHUB_ACTION GITHUB_ACTION_PATH GITHUB_ACTION_REPOSITORY GITHUB_ACTIONS GITHUB_ACTOR
  GITHUB_ACTOR_ID GITHUB_API_URL GITHUB_BASE_REF GITHUB_ENV GITHUB_EVENT_NAME GITHUB_EVENT_PATH
  GITHUB_GRAPHQL_URL GITHUB_HEAD_REF GITHUB_JOB GITHUB_OUTPUT GITHUB_PATH GITHUB_REF
  GITHUB_REF_NAME GITHUB_REF_PROTECTED GITHUB_REF_TYPE GITHUB_REPOSITORY GITHUB_REPOSITORY_ID
  GITHUB_REPOSITORY_OWNER GITHUB_REPOSITORY_OWNER_ID GITHUB_RETENTION_DAYS GITHUB_RUN_ATTEMPT
  GITHUB_RUN_ID GITHUB_RUN_NUMBER GITHUB_SERVER_URL GITHUB_SHA GITHUB_STEP_SUMMARY
  GITHUB_TRIGGERING_ACTOR GITHUB_WORKFLOW GITHUB_WORKFLOW_REF GITHUB_WORKFLOW_SHA GITHUB_WORKSPACE
`.trim().split(/\s+/);

type Config = Pick<Options, "example" | "envFile" | "checkEnv" | "ignore">;

function readConfig(dir: string): Config {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return {};
  let key = "envsweep";
  let config: unknown;
  try {
    const manifest = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    // "envscan" was the package's old name; its key still works when the new one is absent.
    if (manifest.envsweep === undefined) key = "envscan";
    config = manifest[key];
  } catch (error) {
    throw new Error(`cannot read ${file}: ${(error as Error).message}`);
  }
  if (config === undefined) return {};
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    throw new Error(`"${key}" in package.json must be an object`);
  }
  const valid: Record<string, (value: unknown) => boolean> = {
    example: (value) => typeof value === "string",
    envFile: (value) => typeof value === "string",
    checkEnv: (value) => typeof value === "boolean",
    ignore: (value) => Array.isArray(value) && value.every((item) => typeof item === "string"),
  };
  for (const [name, value] of Object.entries(config)) {
    if (!Object.hasOwn(valid, name)) throw new Error(`unknown key "${key}.${name}" in package.json`);
    if (!valid[name](value)) throw new Error(`wrong type for "${key}.${name}" in package.json`);
  }
  return config as Config;
}

/** Source files under `root`, as sorted relative paths with forward slashes. */
function walk(root: string, relative = ""): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) files.push(...walk(root, child));
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) {
      files.push(child);
    }
  }
  return files.sort();
}

function collect(map: Map<string, Location[]>, name: string, location: Location): void {
  const locations = map.get(name) ?? [];
  if (!locations.some((l) => l.file === location.file && l.line === location.line)) {
    locations.push(location);
  }
  map.set(name, locations);
}

export function run(options: Options = {}): Result {
  const dir = path.resolve(options.dir ?? ".");
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`not a directory: ${dir}`);
  }
  const config = readConfig(dir);
  const label = (file: string) => path.relative(dir, file).split(path.sep).join("/");

  // A pattern with "/" or "." is a file glob; anything else is a variable name pattern.
  const fileGlobs: RegExp[] = [];
  const nameGlobs: RegExp[] = [];
  for (const pattern of [...(config.ignore ?? []), ...(options.ignore ?? [])]) {
    if (/[/.]/.test(pattern)) fileGlobs.push(globToRegExp(pattern.replace(/^\.\//, "")));
    else nameGlobs.push(globToRegExp(pattern));
  }
  const platformGlobs = options.defaultIgnores === false ? [] : PLATFORM.map(globToRegExp);
  const byUser = new Set<string>();
  const byPlatform = new Set<string>();
  // The user's list goes first, so the platform count only has what --no-default-ignores would show.
  const ignored = (name: string): boolean => {
    if (nameGlobs.some((glob) => glob.test(name))) byUser.add(name);
    else if (platformGlobs.some((glob) => glob.test(name))) byPlatform.add(name);
    else return false;
    return true;
  };

  const example = options.example ?? config.example;
  let exampleFiles = (example ? [example] : EXAMPLES)
    .map((file) => path.resolve(dir, file))
    .filter((file) => fs.existsSync(file));
  if (example && !exampleFiles.length && !options.fix) {
    throw new Error(`example file not found: ${example}`);
  }

  const wantedEnvFile = options.envFile ?? config.envFile;
  let envFile: string | null = path.resolve(dir, wantedEnvFile ?? ".env");
  if (!fs.existsSync(envFile)) {
    if (wantedEnvFile) throw new Error(`env file not found: ${wantedEnvFile}`);
    envFile = null;
  }

  const files = walk(dir).filter((file) => !fileGlobs.some((glob) => glob.test(file)));
  const used = new Map<string, Location[]>();
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    for (const { name, line } of findReads(source, path.extname(file))) {
      if (!ignored(name)) collect(used, name, { file, line });
    }
  }

  const declared = new Map<string, Location[]>();
  for (const file of exampleFiles) {
    for (const { name, line } of parseEnvFile(fs.readFileSync(file, "utf8"))) {
      if (!ignored(name)) collect(declared, name, { file: label(file), line });
    }
  }

  const pick = (map: Map<string, Location[]>, keep: (name: string) => boolean): Variable[] =>
    [...map.keys()]
      .filter(keep)
      .sort()
      .map((name) => ({ name, locations: map.get(name)! }));

  let missing = pick(used, (name) => !declared.has(name));
  let fixed: string[] = [];
  if (options.fix && missing.length) {
    const target = exampleFiles[0] ?? path.resolve(dir, example ?? EXAMPLES[0]);
    const before = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    const gap = before && !before.endsWith("\n") ? "\n" : "";
    fixed = missing.map((variable) => variable.name);
    // Names only: real values must never end up in the example file.
    fs.appendFileSync(target, gap + fixed.map((name) => `${name}=\n`).join(""));
    if (!exampleFiles.length) exampleFiles = [target];
    missing = [];
  }

  const unused = pick(declared, (name) => !used.has(name));

  const checkedEnv = options.checkEnv ?? config.checkEnv ?? false;
  let unset: Variable[] = [];
  if (envFile || checkedEnv) {
    const set = new Set<string>();
    if (envFile) {
      for (const entry of parseEnvFile(fs.readFileSync(envFile, "utf8"))) {
        if (entry.hasValue) set.add(entry.name);
      }
    }
    if (checkedEnv) {
      for (const [name, value] of Object.entries(options.env ?? process.env)) {
        if (value) set.add(name);
      }
    }
    unset = pick(used, (name) => !set.has(name));
  }

  return {
    ok: !missing.length && !unused.length && !unset.length,
    missing,
    unused,
    unset,
    fixed,
    ignored: { platform: [...byPlatform].sort(), user: [...byUser].sort() },
    exampleFiles: exampleFiles.map(label),
    envFile: envFile && label(envFile),
    checkedEnv,
    filesScanned: files.length,
  };
}
