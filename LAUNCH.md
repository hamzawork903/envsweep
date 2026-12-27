# Launch pack

Post only after `envsweep` 0.1.3 is on npm and the GitHub repo is public. Until then `npx envsweep`
in these texts does not work. Check the comparison table in the README against each tool's own docs
first.

## GitHub repo description

Zero-setup check that the env vars your code reads match your example env file.

## GitHub topics

`env` `dotenv` `environment-variables` `env-example` `dotenv-example` `missing-env` `env-check`
`dotenv-check` `config` `cli` `lint` `ci` `github-actions` `typescript` `nodejs`

## Show HN

**Title:** Show HN: Envsweep – find env vars your code reads but .env.example forgot

**Body:**

envsweep is a small CLI that scans your JavaScript, TypeScript, Vue and Svelte files for env reads
and compares the names with your example env file. It lists what is missing from the file and what
is in the file but never read.

    npx envsweep

No setup, no schema, no runtime dependencies, Node 18+, MIT. It exits 1 on drift, so it works as a
CI step. It never prints env values.

It is a light text scanner, not a parser: it does not detect computed names like process.env[name]
or access through an alias, and it does not validate values.

https://github.com/hamzawork903/envsweep

I would like to hear where it gets your code wrong.

## dev.to

```markdown
---
title: Catch the env vars your .env.example forgot
published: false
tags: node, javascript, cli, devops
---

Code starts reading a new environment variable, and the example env file does not get the line. The
next person to set up the project has no way to know from that file that the variable exists.

I made [envsweep](https://github.com/hamzawork903/envsweep) to check for this. Run it in your project:

    npx envsweep

If `app.js` reads `process.env.API_KEY` and `.env.example` lists only `OLD_TOKEN`, it prints:

    Missing from .env.example (1):
      API_KEY  app.js:1
    Unused (in .env.example, never read) (1):
      OLD_TOKEN  .env.example:1

## What it reads

`process.env.X`, `process.env["X"]`, destructuring from `process.env`, `import.meta.env.X` and
`Deno.env.get("X")`, in js, ts, jsx, tsx, mjs, cjs, vue and svelte files.

It compares those names with `.env.example`, `.env.sample` and `.env.template`. If you have a `.env`
file, it also lists names your code reads that are empty or absent there. Values are never printed.
Variables your platform sets, such as `NODE_ENV`, `CI` or `VERCEL_ENV`, are ignored by default.

## Fixing and CI

`npx envsweep --fix` adds the missing names, with empty values, to the example file.

Exit codes are 0 for no drift, 1 for drift and 2 for an error, so a GitHub Actions job can run it as
is:

    name: env drift
    on: [push, pull_request]
    permissions:
      contents: read
    jobs:
      envsweep:
        runs-on: ubuntu-latest
        steps:
          - uses: actions/checkout@v4
          - uses: actions/setup-node@v4
            with:
              node-version: 22
          - run: npx --yes envsweep

## What it does not do

It is a text scanner, not a full parser. Computed names such as `process.env[name]` and access
through an alias are not detected. It does not validate values, give you types or manage secrets. For
checking values when your app starts, look at envalid.

It has no runtime dependencies, needs Node 18+ and is MIT licensed.
```

## r/node

**Title:** envsweep: check that your .env.example matches what your code actually reads

**Body:**

I made a small CLI for one problem: the code reads an env var that `.env.example` does not list, or
the file lists one that nothing reads.

    npx envsweep

- No setup or schema, no runtime dependencies, Node 18+
- Reads `process.env`, `import.meta.env` and `Deno.env.get` in JS, TS, Vue and Svelte files
- Shows file and line for each name; never prints values
- `--fix` adds missing names to the example file, `--json` for scripts, exit code 1 on drift for CI

Limits: it is a text scanner, so computed names (`process.env[name]`) and aliases are not detected,
and it does not validate values. If you want the app to fail at start-up, dotenv-safe (name from the
example file is absent) or envalid (bad values) are made for that.

MIT: https://github.com/hamzawork903/envsweep

Feedback welcome, especially code it reads wrongly.
