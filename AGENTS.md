# NetLicensing n8n node

The official Labs64 NetLicensing community node for n8n
(`@labs64/n8n-nodes-netlicensing`). Goal: easy to use, and passes n8n
verification.

## Verify every change

```sh
npm run check   # typecheck, lint, tests, build
```

Report a change as done only after this passes. Tests use fakes; nothing
in this repository proves behaviour against the real NetLicensing service.

## Map

| Path | Contents |
| --- | --- |
| `lib/operations.ts` | Library calls, paging, property building, error mapping. No n8n imports |
| `nodes/NetLicensing/fields.ts` | Create and update form fields per resource |
| `nodes/NetLicensing/NetLicensing.node.ts` | Node UI and `execute()` |
| `nodes/NetLicensingTrigger/` | Webhook trigger |
| `credentials/` | API key credential |
| `test/` | `operations.test.ts` for logic, `node.test.ts` for node to HTTP request |
| `examples/` | Importable workflows; update them when parameters change |

## Rules

- All API access goes through `netlicensing-client`. No raw HTTP calls.
- No runtime dependencies. The build bundles the library in browser mode,
  so the output must not use `process.env`, `fs` or other Node modules.
- No JSON input parameters. Add typed fields in `fields.ts`; anything else
  is covered by Custom Properties.
- `n8n.strict` is on: `eslint.config.mjs` must stay the default.
- Parameter and resource `value`s are stored in users' workflows. Renaming
  one breaks them.
- UI text, errors and docs are in English. Delete returns
  `{"deleted": true}`.
- License is MIT.

## Adding or changing an operation

1. Check the method exists in `netlicensing-client` (read its types).
2. Add it to `OPERATIONS` and `executeOperation` in `lib/operations.ts`.
3. Add its fields in `fields.ts` or the node file, and its label in
   `OPERATION_LABELS`.
4. Add a test, then update the operations table and counts in `README.md`.

## Known traps

- `netlicensing-client` 2.0.7 has a broken CommonJS export; the build
  aliases it to the ESM entry.
- Its entities are proxies: assigning a method on one has no effect.
- It serializes unset transaction dates as empty strings; the factory in
  `lib/operations.ts` removes them.

## Ask a human first

- Publishing to npm, pushing a `v*` tag, or changing `publish.yml`.
- Calls against a real NetLicensing account that create, change or delete
  data. Use a dedicated test account only.
- Never commit API keys.

## Superpowers

Write Superpowers specs and plans under `.superpowers/` (`.superpowers/specs/`,
`.superpowers/plans/`), not `docs/superpowers/`. The folder is git-ignored, so
do not commit them.
