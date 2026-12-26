const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const CLI = path.join(__dirname, "..", "dist", "cli.js");

/** A temp project holding `files`; env files are only ever created here, at run time. */
function project(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envsweep-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

function cli(dir, args = [], env = {}) {
  return spawnSync(process.execPath, [CLI, "--dir", dir, ...args], {
    // Some Node releases also read --env-file themselves, relative to the working directory.
    cwd: dir,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
}

function json(dir, args, env) {
  const result = cli(dir, ["--json", ...(args || [])], env);
  return { status: result.status, ...JSON.parse(result.stdout) };
}

const names = (variables) => variables.map((v) => v.name);
const read = (dir, file) => fs.readFileSync(path.join(dir, file), "utf8");

test("cli: no drift exits 0", (t) => {
  const dir = project(t, { "a.js": "process.env.A", ".env.example": "A=\n" });
  const result = cli(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No env drift \(1 files scanned\)/);
});

test("cli: missing and unused are listed with file:line and exit 1", (t) => {
  const dir = project(t, { "src/a.js": "\nprocess.env.NEW", ".env.example": "# x\nOLD=\n" });
  const result = cli(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /NEW {2}src\/a\.js:2/);
  assert.match(result.stdout, /OLD {2}\.env\.example:2/);
});

test("cli: every supported source type in the fixtures", (t) => {
  const dir = project(t);
  fs.cpSync(path.join(__dirname, "fixtures", "basic"), dir, { recursive: true });
  const result = json(dir);
  assert.deepEqual(names(result.missing), [
    "API_KEY", "DB_HOST", "DB_PORT", "REGION", "VITE_API_URL", "VITE_SITE",
  ]);
  assert.deepEqual(result.ignored.platform, ["PORT"]);
  assert.equal(result.filesScanned, 4);
});

test("cli: all extensions are scanned, others are not", (t) => {
  const files = {};
  for (const ext of ["js", "ts", "jsx", "tsx", "mjs", "cjs", "vue", "svelte", "md"]) {
    files[`f.${ext}`] = `process.env.IN_${ext.toUpperCase()}`;
  }
  const result = json(project(t, files));
  assert.equal(result.filesScanned, 8);
  assert.ok(!names(result.missing).includes("IN_MD"));
});

test("cli: build folders are skipped", (t) => {
  const files = {};
  for (const folder of ["node_modules", "dist", "build", ".next", ".git"]) {
    files[`${folder}/a.js`] = "process.env.HIDDEN";
  }
  const result = json(project(t, files));
  assert.equal(result.status, 0);
  assert.equal(result.filesScanned, 0);
});

test("cli: sample and template files count too", (t) => {
  const dir = project(t, {
    "a.js": "process.env.A; process.env.B",
    ".env.sample": "A=\n",
    ".env.template": "B=\n",
  });
  const result = json(dir);
  assert.equal(result.status, 0);
  assert.deepEqual(result.exampleFiles, [".env.sample", ".env.template"]);
});

test("cli: --example picks one file", (t) => {
  const dir = project(t, { "a.js": "process.env.A", ".env.example": "", "conf/vars": "A=\n" });
  assert.equal(json(dir, ["--example", "conf/vars"]).status, 0);
  assert.equal(json(dir, ["--example=conf/vars"]).status, 0);
});

test("cli: a missing example or env file is an error", (t) => {
  const dir = project(t, { "package.json": '{"envsweep":{"envFile":"nope"}}' });
  assert.match(cli(dir).stderr, /env file not found/);
  assert.equal(cli(dir).status, 2);
  assert.equal(cli(dir, ["--example", "nope"]).status, 2);
});

test("cli: the env file is compared when present", (t) => {
  const dir = project(t, {
    "a.js": "process.env.A; process.env.B",
    ".env.example": "A=\nB=\n",
    ".env": "A=secret-value\nB=\n",
  });
  const result = cli(dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Not set in \.env \(1\)/);
  assert.ok(!result.stdout.includes("secret-value"));
});

test("cli: --env-file uses another file", (t) => {
  const dir = project(t, { "a.js": "process.env.A", ".env.example": "A=\n", "prod.vars": "A=1\n" });
  const result = json(dir, ["--env-file", "prod.vars"]);
  assert.equal(result.status, 0);
  assert.equal(result.envFile, "prod.vars");
});

test("cli: --check-env reads the real environment", (t) => {
  const dir = project(t, { "a.js": "process.env.SCAN_A", ".env.example": "SCAN_A=\n" });
  assert.deepEqual(names(json(dir, ["--check-env"]).unset), ["SCAN_A"]);
  assert.equal(json(dir, ["--check-env"], { SCAN_A: "1" }).status, 0);
});

test("cli: --ignore takes names and wildcards", (t) => {
  const dir = project(t, { "a.js": "process.env.A; process.env.CI_X; process.env.CI_Y" });
  assert.deepEqual(names(json(dir, ["--ignore", "CI_*"]).missing), ["A"]);
  assert.equal(json(dir, ["--ignore", "CI_?,A"]).status, 0);
});

test("cli: --ignore takes glob syntax for files, relative to --dir", (t) => {
  const dir = project(t, {
    "a.js": "process.env.A",
    "a.test.js": "process.env.ROOT_TEST",
    "src/deep/b.test.js": "process.env.DEEP_TEST",
    "scripts/x/y.js": "process.env.SCRIPT",
    "v1.js": "process.env.V",
  });
  const args = ["--ignore", "**/*.test.js", "--ignore", "scripts/**", "--ignore", "v?.js"];
  assert.deepEqual(names(json(dir, args).missing), ["A"]);
});

test("cli: NODE_ENV is ignored", (t) => {
  const dir = project(t, { "a.js": "process.env.NODE_ENV" });
  assert.equal(cli(dir).status, 0);
});

test("cli: platform variables are ignored by default, with a note", (t) => {
  const platform = [
    "CI", "CONTEXT", "FLY_APP_NAME", "GITHUB_ACTIONS", "GITHUB_SHA", "NETLIFY",
    "NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL", "NODE_ENV", "PORT", "RAILWAY_ENVIRONMENT",
    "RENDER", "VERCEL", "VERCEL_ENV",
  ];
  // Look like platform names, but are the project's own.
  const own = ["ADMIN_HOSTS", "AWS_REGION", "GITHUB_CLIENT_ID", "GITHUB_TOKEN"];
  const code = [...platform, ...own].map((name) => `process.env.${name};`).join("\n");
  const result = json(project(t, { "a.js": code }));
  assert.deepEqual(names(result.missing), own);
  assert.deepEqual(result.ignored, { platform, user: [] });
});

test("cli: the note counts ignored names and prints no values", (t) => {
  const dir = project(t, {
    "a.js": "process.env.VERCEL; process.env.VERCEL_ENV",
    ".env.example": "PORT=\n",
    ".env": "VERCEL_ENV=secret-value\n",
  });
  const result = cli(dir);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^Ignored 3 platform variables \(use --no-default-ignores to show them\)$/m);
  assert.ok(!result.stdout.includes("secret-value"));
  const clean = project(t, { "a.js": "process.env.A", ".env.example": "A=\n" });
  assert.ok(!cli(clean).stdout.includes("Ignored"));
});

test("cli: a trailing * in --ignore matches by prefix", (t) => {
  const dir = project(t, { "a.js": "process.env.ADMIN_A; process.env.ADMIN_B; process.env.MY_ADMIN" });
  const result = json(dir, ["--ignore", "ADMIN_*"]);
  assert.deepEqual(names(result.missing), ["MY_ADMIN"]);
  assert.deepEqual(result.ignored.user, ["ADMIN_A", "ADMIN_B"]);
});

test("cli: --ignore adds to the built-in list", (t) => {
  const dir = project(t, { "a.js": "process.env.A; process.env.B_1; process.env.CI; process.env.C" });
  const result = cli(dir, ["--ignore", "A,B_*"]);
  assert.match(result.stdout, /Missing from example file \(1\)/);
  assert.match(
    result.stdout,
    /Ignored 1 platform variable \(use --no-default-ignores to show it\) and 2 variables from your ignore list/,
  );
});

test("cli: --no-default-ignores reports platform variables", (t) => {
  const dir = project(t, { "a.js": "process.env.NODE_ENV; process.env.VERCEL_ENV; process.env.A" });
  const result = json(dir, ["--no-default-ignores", "--ignore", "A"]);
  assert.deepEqual(names(result.missing), ["NODE_ENV", "VERCEL_ENV"]);
  assert.deepEqual(result.ignored, { platform: [], user: ["A"] });
});

test("cli: the config ignore array takes wildcards and shows in the note", (t) => {
  const dir = project(t, {
    "a.js": "process.env.ADMIN_A; process.env.ADMIN_B",
    "package.json": JSON.stringify({ envsweep: { ignore: ["ADMIN_*"] } }),
  });
  const result = cli(dir);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /Ignored 2 variables from your ignore list/);
});

test("cli: config in package.json", (t) => {
  const dir = project(t, {
    "a.js": "process.env.A; process.env.SKIP",
    "vars.txt": "A=\n",
    "package.json": JSON.stringify({ envsweep: { example: "vars.txt", ignore: ["SKIP"] } }),
  });
  assert.equal(cli(dir).status, 0);
  // The old "envscan" key is still read.
  const old = { envscan: { example: "vars.txt", ignore: ["SKIP"] } };
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(old));
  assert.equal(cli(dir).status, 0);
});

test("cli: bad config is an error", (t) => {
  const dir = project(t, { "package.json": '{"envsweep":{"ignroe":[]}}' });
  const result = cli(dir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown key/);
});

test("cli: --fix appends names only", (t) => {
  const dir = project(t, {
    "a.js": "process.env.A; process.env.B",
    ".env.example": "A=",
    ".env": "A=1\nB=secret-value\n",
  });
  const result = cli(dir, ["--fix"]);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(read(dir, ".env.example"), "A=\nB=\n");
});

test("cli: --fix creates the example file", (t) => {
  const dir = project(t, { "a.js": "process.env.B; process.env.A" });
  assert.equal(cli(dir, ["--fix"]).status, 0);
  assert.equal(read(dir, ".env.example"), "A=\nB=\n");
  assert.equal(cli(dir).status, 0);
});

test("cli: --fix keeps unused names and still reports them", (t) => {
  const dir = project(t, { "a.js": "process.env.A", ".env.example": "OLD=\n" });
  assert.equal(cli(dir, ["--fix"]).status, 1);
  assert.equal(read(dir, ".env.example"), "OLD=\nA=\n");
});

test("cli: no example file is drift and says what to do", (t) => {
  const result = cli(project(t, { "a.js": "process.env.A" }));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /--fix/);
});

test("cli: --json shape", (t) => {
  const dir = project(t, { "a.js": "process.env.A" });
  const result = json(dir);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, [{ name: "A", locations: [{ file: "a.js", line: 1 }] }]);
  assert.deepEqual(result.unused, []);
});

test("cli: --no-color and piped output have no escape codes", (t) => {
  const dir = project(t, { "a.js": "process.env.A" });
  assert.ok(!cli(dir, ["--no-color"]).stdout.includes("\x1b"));
  assert.ok(!cli(dir).stdout.includes("\x1b"));
});

test("cli: --help, --version and unknown options", (t) => {
  const dir = project(t);
  assert.match(cli(dir, ["--help"]).stdout, /Usage: envsweep/);
  assert.equal(cli(dir, ["--version"]).stdout.trim(), require("../package.json").version);
  assert.equal(cli(dir, ["--nope"]).status, 2);
  assert.equal(cli(dir, ["--example"]).status, 2);
});
