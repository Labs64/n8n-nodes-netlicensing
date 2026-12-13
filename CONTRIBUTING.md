# Contributing

## Develop

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev             # local n8n with the node loaded
npm run lint:typecheck  # lint and typecheck
npm test                # unit tests, no network
npm run check           # all of the above, coverage (90% of lines and branches) and build
npm run scan            # n8n's verification scanner on the local package
npm run demo            # the nodes against the public demo account
```

CI runs on Node 22, 24 and 26 and ends with the demo, which is skipped for pull
requests from forks and also runs weekly. The demo creates and
deletes entities on the shared public demo account. How the code is organised
is described in [AGENTS.md](AGENTS.md).

## Run in Docker, with public webhooks

```sh
npm run build
docker compose up    # n8n with this node on http://localhost:5678
```

To have the [example workflows](examples/) in the editor, start with:

```sh
IMPORT_EXAMPLES=true docker compose up
```

They are imported unpublished, with their credentials selected: copy
[.env.example](.env.example) to `.env` and add your test account's API key. Each is imported once, so your edits survive restarts. To
get the original back, delete it in n8n and remove its file in
`/home/node/.n8n/netlicensing-examples/`, or start over with
`docker compose down -v`, which deletes all local n8n data.

NetLicensing cannot call `localhost`. To have every example work, including
real webhooks, build and start with a
[Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/);
it needs no account:

```sh
npm run examples
```

n8n prints `Public webhook address: https://….trycloudflare.com/` and uses it
for webhooks and forms. Keep working in the editor at `localhost`. Stop with
`docker compose -f docker-compose.yaml -f docker-compose.tunnel.yaml down`.

- Through the tunnel, only `POST` to `/webhook/…` and `/webhook-test/…`, and
  forms (`/form/…`, `/form-test/…`, `/form-waiting/…`) get through, at most 10
  requests a second. The editor, the API and waiting webhooks answer 404. Paths
  may hold letters, digits, `-`, `_` and `/`. See
  [docker/tunnel-proxy.conf](docker/tunnel-proxy.conf).
- A `/form-test/` link works after **Execute workflow**, for one submission. A
  published workflow's `/form/` link keeps working.
- Anyone who has the address can call your published webhooks and open your
  forms, so give your own Webhook and Form nodes authentication. The examples'
  forms have it, and the NetLicensing trigger checks its secret. A
  `DEMO_FORM_PASSWORD` shorter than 12 characters is refused.
- The address changes when the tunnel restarts, and n8n does not re-register by
  itself. Restart n8n too, then unpublish and publish each workflow with a
  NetLicensing trigger. Unpublish them before you stop for good, or the
  registration stays in NetLicensing.
- Cloudflare offers quick tunnels for testing only, and can read the traffic.
  Use a test account.

After a change, run `npm run build` and restart the `n8n` service.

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
