# @labs64/n8n-nodes-netlicensing

The official n8n community node for [Labs64 NetLicensing](https://netlicensing.io).
It wraps the official JavaScript client library
[`netlicensing-client`](https://www.npmjs.com/package/netlicensing-client)
2.0.7, so every operation is a real library method, not raw HTTP.

**Status: not yet published.** See [Before publishing](#before-publishing).

## Install

In n8n: **Settings > Community Nodes > Install**, enter
`@labs64/n8n-nodes-netlicensing`. Then add a **NetLicensing API**
credential with an API key and drag the **NetLicensing** node into a
workflow. This works once the package is on npm.

## Why programmatic, not declarative

n8n recommends declarative nodes for plain REST APIs. This node is
programmatic (`execute()`) because all calls go through the
`netlicensing-client` library: entity factories, the generic
property/value envelope, validation parameters and pagination are handled
by the library, and the node maps n8n parameters to library calls and
normalizes entities, pages and validation results back to plain JSON.
The trigger node also needs programmatic webhook lifecycle methods.

n8n Cloud verified community nodes must have **zero runtime
dependencies**, so `npm run build` bundles `netlicensing-client` and
`axios` into `dist/lib/operations.js` with esbuild; both are
devDependencies and the published package has no runtime dependencies.
Bundling also works around a packaging bug in netlicensing-client 2.0.7:
its `exports.require` points at `dist/index.cjs`, which is not in the
tarball, so plain CommonJS `require('netlicensing-client')` fails. The
build aliases the package to its ESM entry `dist/index.mjs`. Fixing that
export upstream would let consumers drop the alias.

## Nodes

- **NetLicensing** — 11 resources, 52 operations, usable as an AI tool
- **NetLicensing Trigger** — webhook receiver; on activation it registers
  a NetLicensing Notification (protocol `WEBHOOK`) for the selected
  events via the library and deletes it on deactivation

## Operations

| Resource | Operations |
| --- | --- |
| Product | Create, Delete, Get, List, Update |
| Product Module | Create, Delete, Get, List, Update |
| License Template | Create, Delete, Get, List, Update |
| Licensee | Create, Delete, Get, List, Transfer Licenses, Update, Validate |
| License | Create, Delete, Get, List, Update |
| Bundle | Create, Delete, Get, List, Obtain Bundle, Update |
| Token (Shop / API Key / Action) | Create, Delete, Get, List |
| Transaction | Create, Get, List, Update |
| Notification (Webhook) | Create, Delete, Get, List, Update |
| Payment Method | Get, List, Update |
| Utility | List Countries, List License Types, List Licensing Models |

Create shows the required fields directly; everything else is under
**Additional Fields** (create) or **Update Fields** (update). Anything
without a dedicated field, such as model-specific or your own
properties, goes under **Custom Properties**.

**Get Many** has *Return All* / *Limit* and name-value *Filters*.
Product, product module, license template and licensee are picked from
dropdowns loaded from your account (up to 1000 entries; use an
expression beyond that). Validate takes product number (auto-create),
licensee name and secret, dry run and per-module parameters such as
module `M-FLOAT`, name `sessionId`. Validation values are strings as
sent by the server, `valid` is `"true"` or `"false"`. Delete returns
`{"deleted": true}`.

## Credentials

Create a **NetLicensing API** credential with an API key from the
Management Console. Base URL defaults to
`https://go.netlicensing.io/core/v2/rest`.

Use the least-privileged key role that covers the workflow:

- `ROLE_APIKEY_LICENSEE` — validation only
- `ROLE_APIKEY_OPERATION` / `ROLE_APIKEY_MAINTENANCE` — creating
  licensees and licenses in backend workflows
- `ROLE_APIKEY_ADMIN` — only when a workflow truly needs it

Never put an account password or an admin key into a workflow that ships
to customers. The credential Test button calls
`GET /utility/licensingModels` with HTTP Basic, username `apiKey`.

## Run n8n locally

```yaml
services:
  n8n:
    image: n8nio/n8n
    ports:
      - "5678:5678"
    environment:
      - GENERIC_TIMEZONE=Europe/Berlin
      - TZ=Europe/Berlin
      - N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true
    volumes:
      - n8n_data:/home/node/.n8n
    restart: unless-stopped
volumes:
  n8n_data:
```

`docker compose up -d`, then open http://localhost:5678. The volume holds
workflows, credentials and the encryption key; losing it loses the keys.

## Develop this node

Requires Node.js 22.23+ (the client library requires
`^22.23.4 || ^24.22.1 || >=26.12.1`).

```sh
npm install
npm run check     # everything below, as CI runs it
npm test          # unit tests, mocked library, no network, no keys
npm run typecheck
npm run build     # n8n-node build
npm run dev       # n8n-node dev, local n8n with the node loaded
npm run lint      # n8n-node lint, strict/cloud config
```

To load the built node into your own n8n instance, mount or copy this
package into the custom extensions folder and restart n8n:

```sh
npm run build
mkdir -p ~/.n8n/custom
cp -r . ~/.n8n/custom/@labs64/n8n-nodes-netlicensing
# or set N8N_CUSTOM_EXTENSIONS to a folder containing the package
```

Exact custom-extension loading depends on the n8n version; `npm run dev`
is the supported development path. Once published to npm, users install
it from Settings > Community Nodes by package name
`@labs64/n8n-nodes-netlicensing`.

## Example workflows

In `examples/`, import via Workflows > Import from File, then select
your credential and replace placeholder numbers:

- `stripe-payment-to-license.json` — payment webhook, create licensee,
  create license. Replace the webhook with the Stripe Trigger in real use
- `expiry-reminder.json` — daily schedule, list licensees, dry-run
  validate each; add a filter and Slack/email step for expiring modules
- `webhook-to-crm.json` — NetLicensing Trigger to licensee lookup; add
  your CRM node after it

## Gaps and unverified parts

- The JavaScript library has no signed-response verification and no
  offline validation; this node inherits that. It trusts HTTPS
- Library methods not present in 2.0.7 types are not exposed, notably
  pricing-table rendering, reporting and discount resolution mentioned
  for other clients. No raw HTTP bypass is used for them
- Token update, transaction delete and payment method create/delete do
  not exist in the library and are therefore absent
- The trigger registers its webhook with a random secret in the URL and
  rejects requests without it. It is unverified that NetLicensing keeps
  the query string. Serve n8n over HTTPS so the secret is not sent in
  clear text
- Webhook payload format is unverified against a live account. The
  trigger passes the body through unchanged and filters by event only
  when the payload carries an `event`, `eventType` or `type` field.
  Event names are the library `NotificationEvent` values:
  `LICENSEE_CREATED`, `LICENSE_CREATED`, `WARNING_LEVEL_CHANGED`,
  `PAYMENT_TRANSACTION_PROCESSED`
- Field choices for transaction source are limited to Shop and Obtain
  Bundle; use an expression for other values

## Before publishing

1. Test every operation, the credential test and the trigger webhook
   against a dedicated NetLicensing test account. Nothing has run
   against the real service yet.
2. Put the package in a public GitHub repository and add its URL as
   `repository` in `package.json`; it must match the npm listing.
3. Add the `NPM_TOKEN` secret, then push a `v*` tag.
   `.github/workflows/publish.yml` publishes with provenance, which n8n
   requires for verification.
4. Run `npx @n8n/scan-community-package @labs64/n8n-nodes-netlicensing`.
5. Open risk: n8n verification forbids external dependencies and does
   not say whether bundled libraries are acceptable. If they reject the
   bundle, the client library has to be replaced with n8n's HTTP helper.
6. Confirm the icon is the official logo.

## License

MIT, see LICENSE.
