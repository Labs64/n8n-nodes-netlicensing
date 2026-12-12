---
name: prose-rules
description: Use when writing or reviewing prose of the NetLicensing n8n node - README, field descriptions, commit messages, PR descriptions and release notes.
---

# Prose rules

- Clear, plain and short: no marketing, no emoji. Say what the node does and
  what the reader does next.
- Every claim matches the code and the live API. Never describe a feature the
  node does not have: it does not verify signatures and cannot validate offline.
- Field and operation text follows n8n's UX guidelines: Title Case names,
  sentence case descriptions, booleans start with "Whether".
- README: one example per task. Link only pages that answer 200.
- Release notes go into the GitHub release, in the sections "New", "Fixed" and
  "Behaviour change". Under "Behaviour change", say what users must do.
- Commit subjects: imperative, under about 70 characters. The body says what
  changes for a user and why.
- Never name other vendors' products in code, docs or commits.
