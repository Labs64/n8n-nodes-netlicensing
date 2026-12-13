---
name: build-and-test
description: Use when building or testing the NetLicensing n8n node - toolchain, commands and what needs care.
---

# Build and test

Node 22, 24 or 26 (CI runs all three). `npm ci` installs everything.

    npm run lint:typecheck   # n8n-node lint and tsc --noEmit
    npm test                 # unit tests, no network
    npm run test:coverage    # same, fails below 90% of the lines or branches
    npm run build            # n8n-node build into dist/
    npm run check            # all of the above
    npm run scan             # n8n's verification scanner (needs network)

`dist/` is not committed. n8n loads the files listed under `n8n` in
`package.json`.

## Care needed

- `npm run demo` creates and deletes entities on the shared public demo
  account; CI runs it too. Say so before running it.
- The release workflow publishes to npm and pushes a tag: ask first.
