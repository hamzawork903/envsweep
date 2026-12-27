# Changelog

## 0.1.3

- GitHub repository renamed to envsweep; package links now point to it.

## 0.1.2

- Fewer false alarms: variables set by the platform (`VERCEL_*`, `NEXT_PUBLIC_VERCEL_*`, `CI`,
  `PORT` and others) are now ignored by default, like `NODE_ENV` already was.
- New `--no-default-ignores` flag reports them again.
- A one-line note says how many variables were ignored.
- `--json` output has a new `ignored` field.

## 0.1.1

- README: new top section with example output and badges, the tool comparison moved up, and a
  ready-to-save GitHub Actions workflow.
- More npm keywords.
- No changes to how the command works.
