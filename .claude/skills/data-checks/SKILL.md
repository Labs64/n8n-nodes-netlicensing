---
name: data-checks
description: Use when a question about the node needs real NetLicensing API behaviour - how to query the API and the public demo account safely.
---

# Data checks

- API: `https://go.netlicensing.io/core/v2/rest`. Schema:
  https://netlicensing.io/NetLicensing-API/v2.x/netlicensing.yaml
- Send `Accept: application/json`. Responses are items with a `type` and
  name/value `property` lists; every value is text.
- The public demo account (`demo` / `demo`) is shared by everyone. Vendor
  accounts need the vendor's own key: ask the user to run the query, never to
  paste a key into the chat.

## Rules

- Reads are free to run.
- Write only entities with numbers you generate (`N8N-DEMO-<kind>-<random>`)
  and delete them in the same session. Never change what you did not create.
  Transactions cannot be deleted: avoid creating them.

## Pitfalls

- A missing entity answers 400, not 404.
- Lists return at most 100 items: page with `filter=page=<n>;items=100`.
- A parent scope (`productNumber`, `licenseeNumber`, ...) works only inside
  the `filter` parameter.
- Deleting a product does not delete its tokens.

Say that a result holds for the account you queried at that time, and name the
request so it can be repeated.
