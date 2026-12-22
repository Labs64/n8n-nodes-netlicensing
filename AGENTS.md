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

A change to what a user sees or clicks is also tried in a real n8n
(`docker compose up`); if you could not, say so.

Skills with more detail are in `.claude/skills/`.

## Sources of truth

Read the live page before relying on it: these change, and memory of them
goes stale.

| For | Source |
| --- | --- |
| Submission and publishing | [Submit community nodes](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes) |
| Technical requirements | [Verification guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines) |
| UI, wording, errors | [UX guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines) |
| Operations and behaviour | [REST API wiki](https://netlicensing.io/wiki/restful-api) |
| Paths, parameters, fields | [OpenAPI spec](https://netlicensing.io/NetLicensing-API/v2.x/netlicensing.yaml) |
| Response structure and types | [Context schema 2.1 (XSD)](https://go.netlicensing.io/schema/context/netlicensing-context-2.1.xsd), written for XML; the node uses JSON |

If the NetLicensing sources disagree with each other or with the service,
check against the demo account and report the difference; do not guess.

## n8n standards

Every change keeps these true. The linked pages win over this summary.

- Package: name `@labs64/n8n-nodes-netlicensing`, keyword
  `n8n-community-node-package`, nodes and credentials listed under `n8n` in
  `package.json`, MIT, public repository matching npm, README with usage,
  authentication and examples.
- Published only by the GitHub Actions workflow, with npm provenance.
- No runtime dependencies; no access to environment variables or files.
- One service per package. No logic or flow-control nodes.
- UX: Title Case for names and labels, sentence case for descriptions and
  actions; boolean descriptions start with "Whether"; placeholders start with
  "e.g."; secrets are password fields; entities are picked with resource
  locators; more than 10 returned fields need **Simplify** (**Output** for AI
  tools); sorting has its own collection; errors say what happened and how to
  fix it.

After a release, scan the published package:

```sh
npx @n8n/scan-community-package@latest @labs64/n8n-nodes-netlicensing
```

## Node.js practice

- TypeScript in strict mode, `async`/`await`, no unhandled promises.
- Support the versions in `engines`; CI tests each supported release.
- Install with `npm ci`; keep the lockfile committed. Updates come through
  Dependabot.
- New behaviour and bug fixes start with a failing test. Coverage stays at or
  above the thresholds in `vitest.config.mjs`; do not lower them.
- Bound what is held in memory and what is requested per run.

## Staying up to date

Before a release, and whenever asked to review the node:

1. Compare the OpenAPI spec and the wiki with `OPERATIONS`, the fields and the
   response conversion in `api.ts`: new, changed or removed operations,
   parameters, values and numeric or boolean fields.
2. Re-read the three n8n pages for new requirements and dates.
3. Check `npm outdated` for the n8n tooling (`@n8n/node-cli`,
   `n8n-workflow`).
4. Report the gaps with their source. Fix only what was asked.

## Map

| Path | Contents |
| --- | --- |
| `nodes/NetLicensing/api.ts` | REST API: requests, responses, paging, errors. No n8n imports |
| `nodes/NetLicensing/transport.ts` | Sends requests through n8n's HTTP helper |
| `nodes/NetLicensing/fields.ts` | Create and update form fields per resource |
| `nodes/NetLicensing/versions.ts` | What node versions 2 and 2.1 change: pickers, sorting, Simplify, required fields |
| `nodes/NetLicensing/NetLicensing.node.ts` | Node UI and `execute()` |
| `nodes/NetLicensingTrigger/` | Webhook trigger |
| `credentials/` | API key credential (HTTP Basic, user `apiKey`) |
| `test/` | `api`, `node` (also checks the examples), `trigger`, `ux` and `limits` tests; `demo.live.ts` runs against the demo account |
| `examples/` | Importable workflows; update them when parameters change |

## Rules

- No runtime dependencies and no bundling. HTTP goes through n8n's
  `httpRequestWithAuthentication`. n8n's scanner rejects `setTimeout`,
  `process`, `globalThis` and most imports, which rules out HTTP libraries.
- Saved nodes keep their node version (1, 2 or 2.1, and 2.2 once released): the parameters and output
  of a released version must not change. Version differences live in
  `versions.ts`.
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

1. Look up the request in the REST API wiki and the OpenAPI spec.
2. Add it to `OPERATIONS` and `executeOperation` in `api.ts`.
3. Add its fields in `fields.ts` or the node file, and its label in
   `OPERATION_LABELS`.
4. Add a test, then update the operations table in `README.md`.

## Known traps

- Add only what the sources of truth document.
- `npm run demo` is the proof against the real service; extend it with each
  new operation.
- Never retry a rejected login: it could lock the shared demo account.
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
