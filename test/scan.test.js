const { test } = require("node:test");
const assert = require("node:assert/strict");
const { findReads } = require("../dist/scan");
const { parseEnvFile } = require("../dist/envfile");

const names = (source, ext) => findReads(source, ext).map((read) => read.name);

test("scan: process.env.X and optional chaining", () => {
  assert.deepEqual(names("f(process.env.A, process.env?.B, process?.env.C)"), ["A", "B", "C"]);
});

test("scan: bracket access with any quote", () => {
  const source = "process.env['A']; process.env[\"B\"]; process.env[`C`]; process.env?.['D']";
  assert.deepEqual(names(source), ["A", "B", "C", "D"]);
});

test("scan: dynamic access and method calls are skipped", () => {
  assert.deepEqual(names("process.env[name]; process.env.hasOwnProperty('x')"), []);
});

test("scan: destructuring with rename, default, comment and rest", () => {
  const source = "const {\n  A,\n  B: b = 'x,y', // c, D\n  ...rest\n} = process.env;";
  assert.deepEqual(findReads(source), [
    { name: "A", line: 2 },
    { name: "B", line: 3 },
  ]);
});

test("scan: destructuring with nested default and type annotation", () => {
  const source = "const { A = {}, B }: NodeJS.ProcessEnv = process.env;";
  assert.deepEqual(names(source, ".ts"), ["A", "B"]);
});

test("scan: import.meta.env, without Vite built-ins", () => {
  const source = "import.meta.env.VITE_A; import.meta.env.DEV; const { MODE, VITE_B } = import.meta.env;";
  assert.deepEqual(names(source), ["VITE_A", "VITE_B"]);
});

test("scan: Deno.env.get", () => {
  assert.deepEqual(names('Deno.env.get("A"); Deno.env.get(\'B\')'), ["A", "B"]);
});

test("scan: comments and strings are not reads", () => {
  const source = '// process.env.A\n/* process.env.B */\nconst s = "process.env.C";\nprocess.env.D';
  assert.deepEqual(findReads(source), [{ name: "D", line: 4 }]);
});

test("scan: template literals count only inside ${}", () => {
  assert.deepEqual(names("`url ${process.env.A} process.env.B`; process.env.C"), ["A", "C"]);
});

test("scan: regex literals with quotes do not hide code", () => {
  assert.deepEqual(names("const r = /['\"]/; const u = 'http://x'; process.env.A"), ["A"]);
});

test("scan: writes and deletes are not reads", () => {
  const source = "process.env.A = '1'; delete process.env.B; if (process.env.C === 'x') {}";
  assert.deepEqual(names(source), ["C"]);
});

test("scan: apostrophes and closing tags in markup", () => {
  const source = "<p>don't</p> <p>{process.env.A} isn't</p>";
  assert.deepEqual(names(source, ".svelte"), ["A"]);
});

test("env file: export, comments and empty values", () => {
  const entries = parseEnvFile('# c\nexport A=1\nB=\nC=""\nD= # todo\n');
  assert.deepEqual(
    entries.map((e) => [e.name, e.line, e.hasValue]),
    [["A", 2, true], ["B", 3, false], ["C", 4, false], ["D", 5, false]],
  );
});

test("env file: multi-line quoted values are one entry", () => {
  const entries = parseEnvFile('KEY="line one\nNOT=a-name\nend"\nB=2\n');
  assert.deepEqual(entries.map((e) => e.name), ["KEY", "B"]);
});
