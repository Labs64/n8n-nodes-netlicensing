---
name: review-checklist
description: Use when reviewing a change to the NetLicensing n8n node - risk areas, compatibility promises and recurring defects.
---

# Review checklist

## Compatibility

- Parameter names and option values are stored in users' workflows: renaming or
  moving one breaks them. Say so under "Behaviour change".
- Output shapes are used in expressions.

## Security

- Credentials go only through `httpRequestWithAuthentication`.
- The trigger rejects requests without its secret.
- Example webhooks that change data require authentication.
- A filter key or value must not add a second filter (`;`).
- Numbers go into URL paths through `encodeURIComponent`.

## API contracts

- Identifiers stay text (`'007'` is not `7`); only known booleans and numbers
  are converted.
- A field left out of an update keeps its value; an empty string clears it.

## n8n verification

- No runtime dependencies, no `process`, `setTimeout` or `globalThis`.
  `npm run scan` must pass.
