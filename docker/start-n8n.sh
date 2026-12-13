#!/bin/sh
# Installs the node built in dist/ and, with the tunnel, sets N8N_WEBHOOK_URL.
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

exec /docker-entrypoint.sh "$@"
