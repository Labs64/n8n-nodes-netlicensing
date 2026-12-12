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

CI runs on Node 22, 24 and 26 and ends with the demo, which is skipped for pull
requests from forks and also runs weekly. The demo creates and
deletes entities on the shared public demo account. How the code is organised
is described in [AGENTS.md](AGENTS.md).

## Not covered by the demo

Check these by hand in a running n8n:

- the credential **Test** button
- that NetLicensing events reach the trigger. The demo only shows that the
  webhook is registered with its secret
- the format of the webhook payload; the trigger passes the body through. It
  reads the event name from `entities.Event[0].name` of the standard payload, or
  from an `event`, `eventType` or `type` field, and filters only if it finds one

## Release

Start the **n8n Node - Release** workflow on `master` with a version
(`0.1.0`) or `patch`, `minor` or `major`. It runs CI, publishes to npm with
provenance, then commits the version, tags it and creates the GitHub release.
Edit the release notes into **New**, **Fixed** and **Behaviour change**.

A version with a hyphen, such as `0.3.0-beta.1`, is published under the npm tag
`next`. The run stops before publishing if `master` moved since it started:
start it again. If the push fails after npm has published, commit the version to
`package.json` and `package-lock.json`, tag it and create the GitHub release by
hand; npm does not accept the same version twice.

Publishing uses npm
[trusted publishing](https://docs.npmjs.com/trusted-publishers): the workflow
needs no token.

### Set up once

npm can add a trusted publisher only to a package that exists. Publish a
placeholder by hand, from a clean checkout:

```sh
npm login
npm ci && npm run build
npm version 0.0.1 --no-git-tag-version
npm publish --access public
git checkout package.json package-lock.json
```

Then, on npmjs.com under the package's **Settings > Trusted publishing**, add
GitHub Actions with:

| Field | Value |
| --- | --- |
| Organization or user | `Labs64` |
| Repository | `n8n-nodes-netlicensing` |
| Workflow filename | `n8n-netlicensing-release.yml` |
| Environment name | `npm-publish` |
| Allowed actions | also tick **npm publish** |

The first successful publish must follow within 2 days, so run the release
right away.

After the first release, submit the package in the
[n8n Creator Portal](https://creators.n8n.io/nodes) for verification.
