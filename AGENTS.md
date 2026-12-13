# NetLicensing n8n node

The official Labs64 NetLicensing community node for n8n
(`@labs64/n8n-nodes-netlicensing`). Goal: easy to use, and passes n8n
verification.

## Verify every change

```sh
npm run check   # lint, typecheck, tests with coverage, build
npm run scan    # n8n's verification scanner; needs network
```

Report a change as done only after both pass. Unit tests use fakes;
`npm run demo` runs the nodes against the public demo account.

Skills with more detail are in `.claude/skills/`.

## Map

| Path | Contents |
| --- | --- |
| `nodes/NetLicensing/api.ts` | REST API: requests, responses, paging, errors. No n8n imports |
| `nodes/NetLicensing/transport.ts` | Sends requests through n8n's HTTP helper |
| `nodes/NetLicensing/fields.ts` | Create and update form fields per resource |
| `nodes/NetLicensing/versions.ts` | What node version 2 changes: pickers, sorting, Simplify |
| `nodes/NetLicensing/NetLicensing.node.ts` | Node UI and `execute()` |
| `nodes/NetLicensingTrigger/` | Webhook trigger |
| `credentials/` | API key credential (HTTP Basic, user `apiKey`) |
| `test/` | `api`, `node` (also checks the examples) and `trigger` tests |
| `examples/` | Importable workflows; update them when parameters change |

## Rules

- No runtime dependencies and no bundling. HTTP goes through n8n's
  `httpRequestWithAuthentication`. n8n's scanner rejects `setTimeout`,
  `process`, `globalThis` and most imports, which rules out HTTP libraries.
- Saved workflows stay on node version 1: its parameters and output must not
  change. Version 2 differences live in `versions.ts`.
- No JSON input parameters. Add typed fields in `fields.ts`; anything else
  is covered by Custom Properties.
- `n8n.strict` is on: `eslint.config.mjs` must stay the default.
- Parameter and resource `value`s are stored in users' workflows. Renaming
  one breaks them.
- UI text, errors and docs are in English. Delete returns
  `{"deleted": true}`.
- TypeScript stays on 5.x until the n8n tooling supports newer versions.
- License is MIT.

## Adding or changing an operation

1. Look up the request in the [REST API](https://netlicensing.io/wiki/restful-api).
2. Add it to `OPERATIONS` and `executeOperation` in `api.ts`.
3. Add its fields in `fields.ts` or the node file, and its label in
   `OPERATION_LABELS`.
4. Add a test, then update the operations table in `README.md`.

## Known traps

- Add only what the REST API wiki or the OpenAPI spec documents.
- `npm run demo` is the proof against the real service; extend it with each
  new operation.

- The API takes form-encoded POSTs and returns every value as a string;
  `api.ts` converts booleans and known numeric fields.
- Transaction dates are `datecreated` and `dateclosed` on the wire.

## Ask a human first

- Running the release workflow or changing it.
- Calls against a real NetLicensing account that create, change or delete
  data. Use a dedicated test account only.
- Never commit API keys.

## Superpowers

Write Superpowers specs and plans under `.superpowers/` (`.superpowers/specs/`,
`.superpowers/plans/`), not `docs/superpowers/`. The folder is git-ignored, so
do not commit them.
