# Contributing

## Develop

Requires Node.js 22 or newer.

```sh
npm install
npm run dev     # local n8n with the node loaded
npm run check   # typecheck, lint, tests, build
npm run scan    # n8n's verification scanner on the local package
```

CI runs `check` and `scan` on every pull request. Tests use a fake server, so
they need no API key. How the code is organised is described in
[AGENTS.md](AGENTS.md).

## Test against NetLicensing

Use a dedicated test account. Before the first release, check:

- every operation and the credential **Test** button
- that the trigger receives events: NetLicensing must keep the `?secret=…`
  part of the webhook URL, or the node rejects every call
- the format of the webhook payload; the trigger passes the body through and
  filters by event only if it has an `event`, `eventType` or `type` field

## Release

1. Set the version in `package.json` (`npm version <version>`).
2. Push the matching tag, for example `v0.1.0`.

The `Publish` workflow checks the package and publishes it to npm with
provenance, which n8n requires. It needs the repository secret `NPM_TOKEN`,
an npm token allowed to publish in the `@labs64` scope.

After the first release, submit the package in the
[n8n Creator Portal](https://creators.n8n.io/nodes) for verification.
