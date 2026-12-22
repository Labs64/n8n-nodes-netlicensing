<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Node for n8n

Official [n8n](https://n8n.io) node for [Labs64 NetLicensing](https://netlicensing.io), a Licensing as a Service platform for software vendors.

[![CI](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/n8n-netlicensing-ci.yml/badge.svg?branch=master)](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/n8n-netlicensing-ci.yml)
[![npm](https://img.shields.io/npm/v/@labs64/n8n-nodes-netlicensing)](https://www.npmjs.com/package/@labs64/n8n-nodes-netlicensing)
[![Downloads](https://img.shields.io/npm/dm/@labs64/n8n-nodes-netlicensing)](https://www.npmjs.com/package/@labs64/n8n-nodes-netlicensing)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/Labs64/n8n-nodes-netlicensing/blob/master/LICENSE)
[![Wiki](https://img.shields.io/badge/Documentation-Wiki-AB6543.svg)](https://netlicensing.io/wiki/)

| When | Use |
|---|---|
| a customer pays in your shop or CRM | **Licensee > Create**, then **License > Create** |
| a customer should buy or renew | **Token > Create** of type Shop, then send its `shopURL` |
| your software needs a license check | **Licensee > Validate** |
| a payment is refunded | **License > Deactivate** |
| a license is running out | **NetLicensing Trigger** with *Warning Level Changed* |

## Install

In n8n, open **Settings > Community Nodes > Install** ([n8n's guide](https://docs.n8n.io/integrations/community-nodes/installation/)) and enter:

```
@labs64/n8n-nodes-netlicensing
```

## Quickstart

1. Add the **NetLicensing** node with **Resource** `Licensee` and **Operation** `Validate`, and create a credential with your [API key](#connect).
2. Enter your customer's number in **Licensee Number**.
3. Add **Options > Dry Run** and execute the step.

```json
{
  "validations": { "M001": { "productModuleNumber": "M001", "valid": true } },
  "ttl": "2026-12-13T00:00:00.000Z"
}
```

Route on `{{ $json.validations.M001.valid }}` with an **IF** node, and treat anything but `true` as not licensed. Some licensing models report `valid` per feature.

Six [example workflows](examples/README.md) go from an empty account to a working license flow.

## Connect

Create an API key in the [NetLicensing Console](https://ui.netlicensing.io/#/settings) and give it the least powerful [role](https://netlicensing.io/wiki/security) that works:

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validation, license transfer, promo codes, Shop and Action tokens, reading products and licenses, getting a licensee |
| `ROLE_APIKEY_ANALYTICS` | also reading the other records (not tokens, notifications or payment methods), reports, pricing tables, order confirmations |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules, license templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything, including event triggers, tokens, notifications, payment methods and changing transactions |

Each operation names the role it needs. Change **Base URL** only for a dedicated or Enterprise endpoint, or a NetLicensing Agent.

## Operations

| Resource | Operations |
|---|---|
| Product | Create, Get, Get Many, Update, Delete, Resolve Promo Code |
| Product Module | Create, Get, Get Many, Update, Delete, Render Pricing Table |
| License Template | Create, Get, Get Many, Update, Delete |
| Licensee (your customer) | Create, Get, Get Many, Update, Delete, Activate, Deactivate, Validate, Transfer Licenses |
| License | Create, Get, Get Many, Update, Delete, Activate, Deactivate |
| Bundle | Create, Get, Get Many, Update, Delete, Obtain |
| Token (shop link, API key, action) | Create, Get, Get Many, Delete |
| Transaction | Create, Get, Get Many, Update, Send Order Confirmation (sends a real email) |
| Notification (webhook) | Create, Get, Get Many, Update, Delete |
| Payment Method | Get, Get Many, Update |
| Report | Get |
| Utility | Get Countries, Currencies, License Types, Licensing Models |

The node also works as a tool for n8n AI agents.

## Trigger

**NetLicensing Trigger** starts a workflow on *License Created*, *Licensee Created*, *Warning Level Changed* or *Payment Transaction Processed*.

- It needs an Admin key and a public HTTPS address; NetLicensing refuses `localhost` and private networks. Behind a proxy, set n8n's `WEBHOOK_URL`.
- Activating the workflow registers a [notification](https://netlicensing.io/wiki/notifications) with a random secret in its address, and deactivating removes it. Calls without the secret get HTTP 401. The secret can appear in access logs of n8n or a proxy, so keep those private.
- The output holds `event` and the payload in `body`, for example `{{ $json.body.entities.Licensee[0].number }}`, `{{ $json.body.entities.License[0].number }}` or `{{ $json.body.entities.Transaction[0].number }}`.
- NetLicensing does not sign notifications, may deliver one twice or not at all, and may not send *Licensee Created* for licensees created through its API. Read the record again before you act on it.

## Validation

Some [licensing models](https://netlicensing.io/wiki/licensing-models) need input. Add it under **Module Parameters**, with the number of the product module:

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Action (check out or check in) |
| Node-Locked | Node Secret, if the module's secret mode is Client |
| Pay-per-Use | Used Quantity (records uses) or Reserve Quantity, never both |

- A validation can start a trial or use up sessions and quota. **Dry Run** prevents that.
- An unknown licensee is created, also in a dry run, if you set the product and it allows auto-creation.
- Reuse a result until its `ttl` to save API calls. A change takes effect at the next validation.

## Good to know

- **Update** changes only the fields you add. To remove all volume discounts, add **Volume Discounts** and leave it empty.
- **Simplify** returns up to ten fields, without your custom properties; turn it off to get everything.
- **Return All** reads at most 10,000 entries. A filter whose expression returns nothing stops the node instead of listing everything.
- NetLicensing documents only a few list filters. The live API also applies parent numbers and, for most lists, `active` (checked on 2026-12-22), so they are sent too. Any other property is compared here after reading the list, which takes more requests. Use **Custom Filters** for those.
- To make **License > Create** safe to repeat, set **Number** to an ID of your source, such as the payment ID: a second run then fails instead of creating another license.
- **Transfer Licenses** needs a source licensee that is marked for transfer. NetLicensing deletes the source afterwards.
- **Force Cascade** on a delete also deletes everything that depends on the record. Deleting cannot be undone.
- Dates are ISO 8601, such as `2026-10-30T12:00:00Z`.
- The number of an API key token *is* the key. Token operations return it, so it appears in the execution data.
- Payment methods are returned without the payment provider's credentials.
- Saved nodes keep their version when you upgrade. Add the node again to get newer fields.

## Errors

You see NetLicensing's own message, with a hint for these:

| Status | Meaning |
|---|---|
| 400 | invalid request, or the record does not exist |
| 401, 403 | wrong API key, or its role is too limited. A 403 without a message means the request was blocked, for example for a local webhook address |
| 402 | your plan does not include the operation |
| 429 | too many requests; it says nothing about the license. The node fails and says how long to wait |

Reads are retried after network errors and 502, 503 and 504. Writes are not, because they might apply twice.

## Development

Needs Node.js 22 or newer. Docker Compose starts a local n8n with this node, the examples and, if you want, a public webhook address. See [CONTRIBUTING](CONTRIBUTING.md).

## Related

- [NetLicensing REST API](https://netlicensing.io/wiki/restful-api)
- [NetLicensing integration for Make](https://github.com/Labs64/NetLicensing-Make)
- [NetLicensing integration for Zapier](https://github.com/Labs64/NetLicensing-Zapier)
- [NetLicensing piece for Activepieces](https://github.com/Labs64/NetLicensing-Activepieces)

## Support

Report bugs and ask questions in [GitHub Issues](https://github.com/Labs64/n8n-nodes-netlicensing/issues).

## License

[MIT License](LICENSE). Built and maintained by [Labs64](https://www.labs64.com).
