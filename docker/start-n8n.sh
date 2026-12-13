#!/bin/sh
# Installs the node built in dist/, imports the examples if asked and, with the
# tunnel, sets N8N_WEBHOOK_URL.
set -eu

if [ ! -d /opt/netlicensing/dist/nodes ]; then
  echo "No build found. Run 'npm run build', then start again." >&2
  exit 1
fi

# Where n8n looks for community packages, so node types keep their real names.
target=/home/node/.n8n/nodes/node_modules/@labs64/n8n-nodes-netlicensing
rm -rf "$target"
mkdir -p "$target"
cp -r /opt/netlicensing/dist /opt/netlicensing/package.json "$target/"

if [ -n "${TUNNEL_INFO_URL:-}" ]; then
  host=
  tries=0
  while [ -z "$host" ]; do
    host=$(node -e 'fetch(process.env.TUNNEL_INFO_URL, { signal: AbortSignal.timeout(2000) })
      .then((r) => r.json())
      .then((b) => /^[a-z0-9-]+\.trycloudflare\.com$/.test(b.hostname) && console.log(b.hostname))
      .catch(() => {})')
    tries=$((tries + 1))
    if [ -z "$host" ] && [ "$tries" -ge 30 ]; then
      echo "The Cloudflare tunnel gave no address. See the cloudflared logs." >&2
      exit 1
    fi
    [ -n "$host" ] || sleep 2
  done
  export N8N_WEBHOOK_URL="https://$host/"
  echo "Public webhook address: $N8N_WEBHOOK_URL"
fi

# Each example is imported once, so that a restart does not undo your edits.
if [ "${IMPORT_EXAMPLES:-false}" = true ]; then
  done_dir=/home/node/.n8n/netlicensing-examples
  mkdir -p "$done_dir"
  for file in /opt/netlicensing/examples/*.json; do
    name=$(basename "$file" .json)
    [ -e "$done_dir/$name" ] && continue
    # The import needs a workflow ID; the examples have none.
    node -e 'const fs = require("fs");
      const [from, to, id] = process.argv.slice(1);
      fs.writeFileSync(to, JSON.stringify({ ...JSON.parse(fs.readFileSync(from)), id, active: false }));
    ' "$file" "/tmp/$name.json" "example-$name"
    if n8n import:workflow --input="/tmp/$name.json"; then
      touch "$done_dir/$name"
    else
      echo "Could not import the example $name." >&2
    fi
  done
fi

exec /docker-entrypoint.sh "$@"
