# envsweep

Find the environment variables your code reads but your example file forgot, and the ones it lists that nothing reads.

[![npm version](https://img.shields.io/npm/v/envsweep)](https://www.npmjs.com/package/envsweep)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

```sh
npx envsweep
```

Output (exit code 1) when `app.js` reads `process.env.API_KEY` and `.env.example` lists only `OLD_TOKEN`:

```text
Missing from .env.example (1):
  API_KEY  app.js:1
Unused (in .env.example, never read) (1):
  OLD_TOKEN  .env.example:1
```

No setup, no schema, no runtime dependencies. Node 18+.

## Why not envalid / dotenv-safe?

These solve related but different problems, and some are a better choice than envsweep.

| Tool | What it is good at | Choose it when |
|------|--------------------|----------------|
| **envalid** | validates and types env values when your app starts | you want the app to refuse bad values. It needs you to declare each variable in code |
| **dotenv-safe** | loads your env file at start-up and fails if a name from the example file is absent | you want a runtime guard. It does not look at what your code reads |
| **varlock** | schema-driven env files with validation, types and protection for secrets | you are ready to adopt a schema and want much more than a drift check |
| **envgap** | compares `.env`, `.env.example` and GitHub Actions secrets | your gap is secrets in CI. It does not scan your code for what is read |
| **envsweep** | a zero-setup static check of code against the example file, for local use and CI | you want to catch drift without changing your app |

(from each project's docs; check before relying)

envsweep reads your source code, so it finds variables your code uses that no env file lists, and
variables listed but never used. Use both if you want.

envsweep does **not** validate values, give you types or manage secrets. It pairs well with a runtime
validator. Check each project's own docs, as features change.

## Try it

Copy and paste this into a shell. It makes a throwaway project, scans it and prints the output above:

```sh
mkdir envsweep-demo && cd envsweep-demo
echo 'const key = process.env.API_KEY;' > app.js
echo 'OLD_TOKEN=' > .env.example
npx envsweep
```

## What it reads

In `js ts jsx tsx mjs cjs vue svelte` files, skipping `node_modules dist build .next .git`:

```js
process.env.X
process.env["X"]
const { X, Y: renamed = "default" } = process.env;
import.meta.env.X
Deno.env.get("X")
```

## What it compares

The names in your code are checked against the example files. All of these that exist are used:

```text
.env.example
.env.sample
.env.template
```

| Result  | Meaning |
|---------|---------|
| Missing | read in code, not in an example file |
| Unused  | in an example file, never read in code |
| Not set | read in code, but empty or absent in the real environment |

"Not set" is checked only when there is a real environment to look at: the default env file below if
it exists, the file given with `--env-file`, or the current process with `--check-env`.

```text
.env
```

Values are never printed or copied.

## Options

| Flag | What it does |
|------|--------------|
| `--dir <path>` | project to scan (default: current directory) |
| `--example <file>` | use only this example file |
| `--env-file <file>` | real env file to compare with |
| `--check-env` | also count variables set in the current environment |
| `--ignore <list>` | names or file globs to leave out, comma-separated, repeatable |
| `--no-default-ignores` | also report [platform variables](#platform-variables) |
| `--fix` | add missing names, with empty values, to the example file (creates it if needed) |
| `--json` | machine-readable output |
| `--no-color` | plain output (`NO_COLOR` works too) |

`--example` and `--env-file` paths are relative to `--dir`.

Exit codes: `0` no drift, `1` drift, `2` error.

### Ignoring

An `--ignore` pattern containing `/` or `.` is a **file glob**, matched against the path relative to
`--dir` with forward slashes. Anything else is a **variable name**.

- `*` matches within one path segment, `?` matches one character, `**` crosses folders.
- `*.test.js` matches only top-level files; use `**/*.test.js` for all of them.

```sh
npx envsweep --ignore 'CI_*,HOME' --ignore '**/*.test.ts' --ignore 'scripts/**'
```

Vite's built-ins (`MODE DEV PROD SSR BASE_URL`) are always ignored when read through
`import.meta.env`.

### Platform variables

Your host or CI sets some variables for you, so they are ignored by default:

| Set by | Ignored names |
|--------|---------------|
| Node and most hosts | `NODE_ENV` `CI` `PORT` |
| Vercel | `VERCEL` `VERCEL_*` `NEXT_PUBLIC_VERCEL_*` |
| Netlify | `NETLIFY` `CONTEXT` |
| Render, Railway, Fly.io | `RENDER` `RAILWAY_*` `FLY_APP_NAME` |
| GitHub Actions | its default `GITHUB_` variables, such as `GITHUB_ACTIONS` `GITHUB_SHA` `GITHUB_REF` |

Other `GITHUB_` names, such as `GITHUB_TOKEN` or `GITHUB_CLIENT_ID`, are still checked. The
wildcards also cover names you may have set yourself, such as `VERCEL_TOKEN`.

When something is ignored, the output ends with a count:

```text
Ignored 3 platform variables (use --no-default-ignores to show them)
```

`--no-default-ignores` turns this list off. Your own `--ignore` and config entries still apply.

### Config in package.json

```json
{
  "envsweep": {
    "example": "config/env.sample",
    "envFile": "config/local.env",
    "checkEnv": false,
    "ignore": ["CI_*", "test/**"]
  }
}
```

Every key is optional. Flags win over config; `ignore` lists are combined.

The old `"envscan"` key is still read as a fallback, only when there is no `"envsweep"` key.

## GitHub Actions

Save this as `.github/workflows/env-drift.yml`. The job fails when envsweep finds drift.

```yaml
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
```

## Limits

envsweep is a light text scanner, not a full parser.

- Computed names such as `process.env[name]` are not detected.
- Env access through an alias (`const env = process.env; env.X`) is not detected.
- Unusual syntax, such as text inside JSX that looks like code, can give a wrong result. Use
  `--ignore` for those.
- It checks that names exist, not that values are valid.
- Some Node releases (20 and later) read an `--env-file` flag themselves, even when it is meant for a
  script. If Node reports the file as not found, run from the project folder or set `envFile` in the
  config instead.

## Links

GitHub repo: hamzawork903/envsweep

Source and issues: <https://github.com/hamzawork903/envsweep>

## Publishing

For maintainers: publishing is manual. Add an npm token as a repository secret named `NPM_TOKEN`,
then run the `publish` workflow from the GitHub Actions tab. It installs, tests, does a dry-run pack
and publishes to npm as `envsweep`.

## License

MIT
