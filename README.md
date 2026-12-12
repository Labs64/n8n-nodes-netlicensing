<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Node for n8n

Official n8n community node, built for [Labs64 NetLicensing](https://netlicensing.io).

[![CI](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@labs64/n8n-nodes-netlicensing)](https://www.npmjs.com/package/@labs64/n8n-nodes-netlicensing)
[![Downloads](https://img.shields.io/npm/dm/@labs64/n8n-nodes-netlicensing)](https://www.npmjs.com/package/@labs64/n8n-nodes-netlicensing)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/Labs64/n8n-nodes-netlicensing/blob/master/LICENSE)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

Validate licenses in your workflows, and manage products, customers and licenses without writing code. For example, create a license when a payment arrives, or warn a customer before a subscription ends.

## Install

In n8n, open **Settings > Community Nodes > Install** and enter:

```
@labs64/n8n-nodes-netlicensing
```

See [n8n's guide to community nodes](https://docs.n8n.io/integrations/community-nodes/installation/) if you don't find that menu.

## Quickstart

Check whether a customer may use your product:

1. Create a **NetLicensing API** credential with an [API key](https://netlicensing.io/wiki/security) and click **Test**.
2. Add the **NetLicensing** node to a workflow.
3. Set **Resource** to `Licensee` and **Operation** to `Validate`.
4. Enter your customer's number in **Licensee Number**, for example `customer-42`.
5. If NetLicensing should create unknown customers for you, add **Options > Product Name or ID**.

The node returns one entry per product module:

```json
{
  "validations": {
    "M001": { "productModuleNumber": "M001", "valid": true }
  },
  "ttl": "2026-12-13T00:00:00.000Z"
}
```

Which other fields a module returns depends on its [licensing model](https://netlicensing.io/wiki/licensing-models). Route on `{{ $json.validations.M001.valid }}` with an **IF** node.

## Nodes

**NetLicensing** works with these resources. It can also be used as a tool by n8n AI agents.

| Resource | Operations |
|---|---|
| Product | Create, Delete, Get, Get Many, Update |
| Product Module | Create, Delete, Get, Get Many, Update |
| License Template | Create, Delete, Get, Get Many, Update |
| Licensee (your customer) | Create, Delete, Get, Get Many, Transfer Licenses, Update, Validate |
| License | Create, Delete, Get, Get Many, Update |
| Bundle | Create, Delete, Get, Get Many, Obtain, Update |
| Token (shop, API key, action) | Create, Delete, Get, Get Many |
| Transaction | Create, Get, Get Many, Update |
| Notification (webhook) | Create, Delete, Get, Get Many, Update |
| Payment Method | Get, Get Many, Update |
| Utility | Get Countries, Get License Types, Get Licensing Models |

**NetLicensing Trigger** starts a workflow when something happens in NetLicensing: a license or licensee is created, a warning level changes, or a payment is processed. Activating the workflow registers the webhook for you, and deactivating it removes the webhook. Your n8n must be reachable from the internet over HTTPS.

## Working with fields

- Required fields are shown directly. Add the others under **Additional Fields** or **Update Fields**.
- Use **Custom Properties** for your own properties and for settings of a licensing model that have no field.
- **Get Many** offers **Return All**, **Limit** and **Filters**.
- **Delete** returns `{"deleted": true}`. **Options > Force Cascade** also deletes everything that depends on the entity.
- The node does not verify response signatures or validate offline. It relies on HTTPS.

## API keys

Give each workflow the least powerful [API key role](https://netlicensing.io/wiki/security) that works:

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validation only |
| `ROLE_APIKEY_OPERATION`, `ROLE_APIKEY_MAINTENANCE` | creating licensees and licenses |
| `ROLE_APIKEY_ADMIN` | only when a workflow really needs it |

## Examples

Import a file with **Workflows > Import from File**, select your credential and replace the placeholder numbers.

| Workflow | What it does |
|---|---|
| [Payment to license](examples/stripe-payment-to-license.json) | creates a licensee and a license after a payment |
| [Expiry reminder](examples/expiry-reminder.json) | validates all licensees every day; add your own message step |
| [Webhook to CRM](examples/webhook-to-crm.json) | looks up the licensee behind a NetLicensing event; add your CRM node |

## Documentation

| Read | For |
|---|---|
| [Licensing models](https://netlicensing.io/wiki/licensing-models) | Try & Buy, Subscription, Floating, Node-Locked and more |
| [Security](https://netlicensing.io/wiki/security) | API keys and roles |
| [REST API](https://netlicensing.io/wiki/restful-api) | every operation and field |
| [Contributing](CONTRIBUTING.md) | building, testing and releasing this node |

Found a bug or missing something? [Open an issue](https://github.com/Labs64/n8n-nodes-netlicensing/issues). Pull requests are welcome.

## License

[MIT License](https://github.com/Labs64/n8n-nodes-netlicensing/blob/master/LICENSE)
