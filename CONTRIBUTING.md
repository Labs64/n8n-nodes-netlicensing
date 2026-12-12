# Contributing

## Develop

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev             # local n8n with the node loaded
npm run lint:typecheck  # lint and typecheck
npm test                # unit tests, no network
npm run check           # all of the above, coverage (90% of lines) and build
npm run scan            # n8n's verification scanner on the local package
npm run demo            # the nodes against the public demo account
```

CI runs on Node 22, 24 and 26 and ends with the demo. The demo creates and
deletes entities on the shared public demo account. How the code is organised
is described in [AGENTS.md](AGENTS.md).

## Not covered by the demo

Check these by hand in a running n8n:

- the credential **Test** button
- that NetLicensing events reach the trigger. The demo only shows that the
  webhook is registered with its secret
- the format of the webhook payload; the trigger passes the body through and
  filters by event only if it has an `event`, `eventType` or `type` field

## Release

Start the **n8n Node - Release** workflow on `master` with a version
(`0.1.0`) or `patch`, `minor` or `major`. It runs CI, publishes to npm with
provenance, then commits the version, tags it and creates the GitHub release.
Edit the release notes into **New**, **Fixed** and **Behaviour change**.

The first release needs the secret `NPM_TOKEN`, a token allowed to publish in
the `@labs64` scope. Afterwards, add this repository and
`n8n-netlicensing-release.yml` (environment `npm-publish`) as a
[trusted publisher](https://docs.npmjs.com/trusted-publishers) on npm and
delete the secret.

After the first release, submit the package in the
[n8n Creator Portal](https://creators.n8n.io/nodes) for verification.
