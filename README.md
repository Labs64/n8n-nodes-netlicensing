<a href="https://netlicensing.io"><img src="https://netlicensing.io/img/netlicensing-stage-twitter.jpg" alt="Labs64 NetLicensing"></a>

# NetLicensing Node for n8n

Official NetLicensing node for n8n, by [Labs64 NetLicensing](https://netlicensing.io).

[![CI](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/n8n-netlicensing-ci.yml/badge.svg?branch=master)](https://github.com/Labs64/n8n-nodes-netlicensing/actions/workflows/n8n-netlicensing-ci.yml)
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
5. If NetLicensing should create unknown customers for you, add **Options > Product**.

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
| Product | Create, Delete, Get, Get Many, Resolve Promo Code, Update |
| Product Module | Create, Delete, Get, Get Many, Render Pricing Table, Update |
| License Template | Create, Delete, Get, Get Many, Update |
| Licensee (your customer) | Activate, Create, Deactivate, Delete, Get, Get Many, Transfer Licenses, Update, Validate |
| License | Activate, Create, Deactivate, Delete, Get, Get Many, Update |
| Bundle | Create, Delete, Get, Get Many, Obtain, Update |
| Token (shop, API key, action) | Create, Delete, Get, Get Many |
| Transaction | Create, Get, Get Many, Send Order Confirmation, Update |
| Notification (webhook) | Create, Delete, Get, Get Many, Update |
| Payment Method | Get, Get Many, Update |
| Report | Get |
| Utility | Get Countries, Get Currencies, Get License Types, Get Licensing Models |

On newly added nodes, **Return All** reads at most 10,000 results; use **Filters** or a **Limit** for longer lists. **Simplify** is on by default and returns up to ten fields, without your Custom Properties; turn it off to get everything. When an AI agent uses the node, **Output** offers Simplified, Raw or Selected Fields instead. Saved nodes keep their node version when you upgrade, and nodes on version 1 behave as before.

Each operation's description in n8n names the lowest API key role it needs. **Send Order Confirmation** sends a real e-mail.

**NetLicensing Trigger** starts a workflow when something happens in NetLicensing: a license or licensee is created, a warning level changes, or a payment is processed. Activating the workflow registers the webhook for you, and deactivating it removes the webhook. NetLicensing may not send *Licensee Created* for licensees created through its API. NetLicensing only calls HTTPS addresses with a public certificate, and refuses to register `localhost` or private network addresses. If n8n runs locally or behind a proxy, set its `WEBHOOK_URL` to the public address.

The node passes the [notification payload](https://netlicensing.io/wiki/notifications) through in `body`:

| Value | Expression |
|---|---|
| event name | `{{ $json.event }}` |
| new licensee | `{{ $json.body.entities.Licensee[0].number }}` |
| new license, and its licensee | `{{ $json.body.entities.License[0].number }}`, `{{ $json.body.entities.License[0].licensee }}` |
| shop transaction | `{{ $json.body.entities.Transaction[0].number }}` |

- **Events** filtering reads the event name from the standard payload.
- On activation the node checks the registration and replaces it if it was changed or removed. After deleting it in NetLicensing, deactivate and activate the workflow.
- **Webhook secret.** NetLicensing notifications cannot send custom headers and are not signed, so the node proves where a call comes from with a secret in the webhook URL:
  - it is 32 random bytes, new at every activation, and compared in constant time;
  - requests without it are refused with HTTP 401;
  - it is left out of the workflow data, and masked when the NetLicensing node reads notifications. The node also masks a 64-character hex `secret` in the address of your own notifications; read such an address in NetLicensing;
  - it can appear in the access logs of your n8n or proxy. Keep those logs private, and deactivate and activate the workflow to replace it.

NetLicensing does not guarantee delivery and may deliver a notification twice. Make steps that create or charge something safe to repeat.

## Common tasks

| To | Use | Set |
|---|---|---|
| check access | Licensee > Validate | licensee number |
| list a customer's licenses | License > Get Many | **Filters > Licensee** |
| sell a license after a payment | License > Create | licensee and license template |
| let a customer buy or renew | Token > Create | **Token Type** `Shop` and licensee number, then send them the returned `shopURL` |
| block a customer | Licensee > Deactivate | licensee number |
| revoke one license or feature | License > Deactivate | license number |
| give access back | Licensee or License > Activate | the same number |
| move licenses to another customer | Licensee > Transfer Licenses | set **Marked for Transfer** on the source first; NetLicensing then deletes the source |
| sell several licenses at once | Bundle > Obtain | bundle number and licensee number |
| check a promo code | Product > Resolve Promo Code | product and promo code |

A change takes effect the next time the customer validates. An application that caches the result keeps it until its `ttl`.

## Validation

Some licensing models need input. Add it under **Module Parameters**, with the number of the product module it applies to:

| Licensing model | Parameters |
|---|---|
| Floating | Session ID and Action (`checkOut` or `checkIn`), both required; Max Checkout Validity in seconds |
| Node-Locked | Node Secret, required when the module's secret mode is Client |
| Pay-per-Use | Used Quantity (records uses) or Reserve Quantity, never both |

A parameter with a value but without a module number is an error.

A customer with a Floating license needs its Session ID and Action in every validation, also to check or record another module.

**Options > Dry Run** checks without starting trials or using sessions or quota. NetLicensing still creates an unknown licensee if **Product** allows it: leave that empty to save nothing. To save API calls, reuse a result until its `ttl`.

## Working with fields

- Fields that are always required are shown directly. Add the others under **Additional Fields** or **Update Fields**, including those that only some licensing models require; their descriptions say "(required)".
- When you create a product module or license template, the fields that the chosen **Licensing Model** or **License Type** requires are shown directly. Nodes added with 0.3.3 or earlier keep them under **Additional Fields**. **Resolve Promo Code** with **Simplify** returns the discount fields on new nodes; on version 2 nodes it returns the license template fields.
- Use **Custom Properties** for your own properties and for settings of a licensing model that have no field.
- **Get Many** offers **Return All**, **Limit**, **Filters** and **Sort**. Pick a parent from a list: a product for licensees and product modules, a product module for license templates, a licensee for licenses and transactions. Tokens filter by type, transactions by **Shop Only**. Under **Sort**, **Sort By** and **Sort Direction** order the result; transactions are always newest first. **Custom Filters** takes other name and value pairs. NetLicensing applies only a few filters and ignores the others: `active` (not for license templates, transactions, tokens or payment methods), `tokenType` for tokens, and parent numbers such as `productNumber`. The node matches every other name itself, against the value NetLicensing sends, such as `49.90`; it then reads the list 100 entries at a time, so it costs more requests, and except on version 1 nodes it stops after 10,000 entries. A filter you add needs a value: if its expression returns nothing, the node stops instead of listing everything.
- To pick a product, module, licensee or template, search the list or switch to **By Number** and enter it. On new nodes, the item an operation acts on (a product, module, template, licensee or license) takes a number, or can be searched under **From List**. A licensing model is picked from the list or **By Name**.
- **Return All** keeps every result in memory and stops above 10,000. For longer lists, use **Limit** or filter by parent.
- Workflows saved on node version 1 keep their dropdowns, which list the first 1,000 entries (use an expression for others), have sorting inside **Filters**, and have no 10,000 limit.
- A payment method returns its number, whether it is active and its public properties (`paypal.subject`, `stripe.publishableKey`, `stripe.userId`). The others, among them the keys that give access to your payment provider, are left out.
- **Validate** returns `validations` by product module and `ttl`. From version 2.2 it also returns `licensee` and `infos` (messages, such as warnings) when NetLicensing sends them. On the demo account it sent the licensee with **For Offline Use**, not for a plain dry run.
- Nodes added before version 2.2 require a product **Version** and a bundle's **License Template Numbers**, offer the transaction fields that NetLicensing sets itself, and return some amounts, such as `subTotal` and `vatAmount`, as text.
- A token is returned without its private key.
- **Delete** returns `{"deleted": true}`. **Options > Force Cascade** also deletes everything that depends on the entity.
- Dates are ISO 8601, such as `2026-10-30` or `2026-10-30T12:00:00Z`. A price above 0 needs a currency.
- To remove all volume discounts of a product, add **Volume Discounts** to **Update Fields** and leave it empty.
- The node does not verify response signatures or validate offline. It relies on HTTPS.

## API keys

Give each workflow the least powerful [API key role](https://netlicensing.io/wiki/security) that works:

| Role | For |
|---|---|
| `ROLE_APIKEY_LICENSEE` | validation, license transfer, promo codes, Shop and Action tokens, reading products and licenses, getting a licensee |
| `ROLE_APIKEY_ANALYTICS` | also reading all entities but tokens, notifications and payment methods, reports, pricing tables and order confirmations |
| `ROLE_APIKEY_OPERATION` | also changing licensees and licenses, obtaining bundles |
| `ROLE_APIKEY_MAINTENANCE` | also changing products, modules, templates and bundles |
| `ROLE_APIKEY_ADMIN` | everything; only when a workflow really needs it |

The lists need a role that may list those entities. With a smaller role, use **By Number** and enter it.

The number of an API Key token is the key itself. **Token > Create**, **Get** and **Get Many** return it, and n8n keeps it with the execution data.

## Errors

The node shows NetLicensing's own message. Turn on **On Error > Continue** to handle it in the workflow.

| Status | Meaning |
|---|---|
| 400 | invalid request, or the entity does not exist |
| 401, 403 | wrong API key, or its role is too limited. A 403 without a message means the request was blocked, for example for a local webhook address |
| 402 | your plan does not include the operation |
| 429 | too many requests in a short time. Wait as long as the message says; it says nothing about the license |

Requests time out after 30 seconds. A 429 is retried only if `Retry-After`, in seconds or as a date, is 30 seconds or less. NetLicensing sends 300 seconds, so the node fails and says how long to wait. Reads are also retried after network errors and 502, 503 and 504; writes are not, because they might apply twice. **Send Order Confirmation** counts as a write.

To make **License > Create** safe to repeat, set **Number** to an ID of your source, such as the payment ID: a second attempt fails instead of creating another license.

Every request counts towards your plan's [monthly API calls](https://netlicensing.io/wiki/faq-api-rate-limit).

## Examples

Six workflows, from an empty account to a working license flow. Forms stand in
for your shop, so you need nothing but a NetLicensing account. Each workflow
explains itself on a sticky note. They keep their data in n8n
[data tables](https://docs.n8n.io/data/data-tables/), so there are no numbers
to copy around.

### Try them

1. Import the files from [examples/](examples/) with **Workflows > Import from
   File**, or start a local n8n that already has them:

   ```sh
   git clone https://github.com/Labs64/n8n-nodes-netlicensing.git
   cd n8n-nodes-netlicensing
   npm ci && npm run examples
   ```

   This also opens a temporary public address for webhooks and forms, which 06
   needs; see [CONTRIBUTING](CONTRIBUTING.md). To stay on your computer, run
   `npm run build`, then `IMPORT_EXAMPLES=true docker compose up`.

2. Add your credentials:
   - **Local start:** copy `.env.example` to `.env` first and put the API key of
     a test account in it. The credential **NetLicensing demo API Key** and the
     form password are then created and selected for you. An OpenRouter key
     there is optional, for the customer type in 02. It takes effect when 02 is
     first imported: add it later and you select the credential yourself; to
     stop sending data, delete the credential in n8n.
   - **Manual import:** create a **NetLicensing API** credential and, for the
     forms in 02 to 04, a **Basic Auth** credential. Open each NetLicensing node
     once, so that it takes the credential, and select Basic Auth on the form
     nodes.
3. Run **01**, then **02**, then **03**.

Everything the examples create is prefixed `nlic_`: the data tables in n8n and
the product, customer and license numbers in your NetLicensing account.

The examples create real entities in your account.

### 01 · Set up a demo shop

Creates a product, a module and a license template, and remembers their numbers. Run it first. [Workflow file](examples/01_setup_demo_shop.json)

![01 · Set up a demo shop](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/01_setup_demo_shop.png)

### 02 · Sell a license

An order form creates the customer (a *licensee*) and gives them a license. [Workflow file](examples/02_sell_a_license.json)

Optionally, it also classifies a new customer as `business`, `education`,
`private` or `unclear` with the Jev 1.14 model and saves that as the custom
property `customerType`. It also saves how likely the sign-up is spam, from
`0.00` to `1.00`, as `spamProbability`, judged from the domain alone. For this, add an **OpenRouter** credential to
**Classify the customer**; only the domain of the customer's email address is
then sent to OpenRouter and TypeSafe. It is an estimate: do not base a price or access on it.
Without the credential, or if the call fails, the type is `unclear` and the spam
probability `unknown`. n8n runs the
workflow without the credential, but publishes it only with one. Each call costs OpenRouter credits.

![02 · Sell a license](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/02_sell_a_license.png)

### 03 · Check a license

Asks the question your software asks: may this customer use it? [Workflow file](examples/03_check_a_license.json)

![03 · Check a license](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/03_check_a_license.png)

### 04 · Block a customer after a refund

Takes access away, and gives it back. [Workflow file](examples/04_block_after_refund.json)

![04 · Block a customer after a refund](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/04_block_after_refund.png)

### 05 · Remind before a license expires

A daily run that prepares one reminder per expiry date. [Workflow file](examples/05_remind_before_expiry.json)

![05 · Remind before a license expires](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/05_remind_before_expiry.png)

### 06 · React to NetLicensing events

NetLicensing calls n8n when a licensee or license is created; in tests, the call for a new licensee did not always arrive. Needs a public HTTPS address. [Workflow file](examples/06_react_to_events.json)

![06 · React to NetLicensing events](https://raw.githubusercontent.com/Labs64/n8n-nodes-netlicensing/master/docs/images/06_react_to_events.png)

## Compatibility

Built with n8n's community node API version 1. Developed against Node.js 22 and newer.

## Documentation

| Read | For |
|---|---|
| [Licensing models](https://netlicensing.io/wiki/licensing-models) | Try & Buy, Subscription, Floating, Node-Locked and more |
| [Security](https://netlicensing.io/wiki/security) | API keys and roles |
| [REST API](https://netlicensing.io/wiki/restful-api) | every operation and field |
| [Releases](https://github.com/Labs64/n8n-nodes-netlicensing/releases) | what changed in each version |
| [Contributing](CONTRIBUTING.md) | building, testing and releasing this node |

Found a bug or missing something? [Open an issue](https://github.com/Labs64/n8n-nodes-netlicensing/issues). Pull requests are welcome.

## License

[MIT License](https://github.com/Labs64/n8n-nodes-netlicensing/blob/master/LICENSE)
