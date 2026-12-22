# Example workflows

Six workflows, from an empty account to a working license flow. Forms stand in
for your shop, so you need nothing but a NetLicensing account. Each workflow
explains itself on a sticky note. They keep their data in n8n
[data tables](https://docs.n8n.io/data/data-tables/), so there are no numbers
to copy around.

## Try them

1. Import the files from [examples/](.) with **Workflows > Import from
   File**, or start a local n8n that already has them:

   ```sh
   git clone https://github.com/Labs64/n8n-nodes-netlicensing.git
   cd n8n-nodes-netlicensing
   npm ci && npm run examples
   ```

   This also opens a temporary public address for webhooks and forms, which 06
   needs; see [CONTRIBUTING](../CONTRIBUTING.md). To stay on your computer, run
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

## 01 · Set up a demo shop

Creates a product, a module and a license template, and remembers their numbers. Run it first. [Workflow file](01_setup_demo_shop.json)

![01 · Set up a demo shop](../docs/images/01_setup_demo_shop.png)

## 02 · Sell a license

An order form creates the customer (a *licensee*) and gives them a license. [Workflow file](02_sell_a_license.json)

Optionally, it also classifies a new customer as `business`, `education`,
`private` or `unclear` with the Jev 1.14 model and saves that as the custom
property `customerType`. It also saves how likely the sign-up is spam, from
`0.00` to `1.00`, as `spamProbability`, judged from the domain alone. For this, add an **OpenRouter** credential to
**Classify the customer**; only the domain of the customer's email address is
then sent to OpenRouter and TypeSafe. It is an estimate: do not base a price or access on it.
Without the credential, or if the call fails, the type is `unclear` and the spam
probability `unknown`. n8n runs the
workflow without the credential, but publishes it only with one. Each call costs OpenRouter credits.

![02 · Sell a license](../docs/images/02_sell_a_license.png)

## 03 · Check a license

Asks the question your software asks: may this customer use it? [Workflow file](03_check_a_license.json)

![03 · Check a license](../docs/images/03_check_a_license.png)

## 04 · Block a customer after a refund

Takes access away, and gives it back. [Workflow file](04_block_after_refund.json)

![04 · Block a customer after a refund](../docs/images/04_block_after_refund.png)

## 05 · Remind before a license expires

A daily run that prepares one reminder per expiry date. [Workflow file](05_remind_before_expiry.json)

![05 · Remind before a license expires](../docs/images/05_remind_before_expiry.png)

## 06 · React to NetLicensing events

NetLicensing calls n8n when a licensee or license is created; in tests, the call for a new licensee did not always arrive. Needs a public HTTPS address. [Workflow file](06_react_to_events.json)

![06 · React to NetLicensing events](../docs/images/06_react_to_events.png)
