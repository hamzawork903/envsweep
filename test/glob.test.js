const { test } = require("node:test");
const assert = require("node:assert/strict");
const { globToRegExp } = require("../dist/glob");

const matches = (glob, file) => globToRegExp(glob).test(file);

test("glob: * stays inside one segment", () => {
  assert.ok(matches("src/*.js", "src/a.js"));
  assert.ok(!matches("src/*.js", "src/lib/a.js"));
});

test("glob: ** crosses segments", () => {
  assert.ok(matches("src/**", "src/lib/deep/a.js"));
  assert.ok(!matches("src/**", "other/a.js"));
});

test("glob: **/ also matches no directory", () => {
  assert.ok(matches("**/*.test.ts", "a.test.ts"));
  assert.ok(matches("**/*.test.ts", "x/y/a.test.ts"));
  assert.ok(matches("a/**/b.js", "a/b.js"));
});

test("glob: ? is exactly one character, never a slash", () => {
  assert.ok(matches("a?.js", "ab.js"));
  assert.ok(!matches("a?.js", "a.js"));
  assert.ok(!matches("a?b.js", "a/b.js"));
});

test("glob: other regex characters are literal", () => {
  assert.ok(matches("app/[id]/page.tsx", "app/[id]/page.tsx"));
  assert.ok(!matches("a.js", "abjs"));
});
