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
  # The forms are public then, so a password of your own must be hard to guess.
  if [ -n "${DEMO_FORM_PASSWORD:-}" ] && [ "${#DEMO_FORM_PASSWORD}" -lt 12 ]; then
    echo "DEMO_FORM_PASSWORD is too short for a public tunnel: use 12 characters or more, or leave it empty." >&2
    exit 1
  fi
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

  # n8n has no encryption key before its first start, so the credentials are
  # created in the background once the server is ready.
  create_credentials() {
    until node -e 'fetch("http://127.0.0.1:5678/healthz/readiness").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'; do
      sleep 2
    done
    # Creates a credential once. A value set in .env, or a generated one,
    # replaces it.
    # Arguments: id, name, type, new value, data as a JavaScript expression.
    credential() {
      [ -e "$done_dir/$1" ] && [ -z "$4" ] && return 0
      file=$(mktemp)
      node -e 'const [id, name, type, data] = process.argv.slice(1);
        process.stdout.write(JSON.stringify([{ id, name, type, data: eval(`(${data})`) }]));
      ' "$1" "$2" "$3" "$5" > "$file"
      if n8n import:credentials --input="$file"; then
        touch "$done_dir/$1"
        # So that the tunnel can tell a generated password from one of your own.
        if [ "$1" = nlicDemoForm ]; then
          if [ -n "${generated:-}" ]; then
            touch "$done_dir/generated-form-password"
          else
            rm -f "$done_dir/generated-form-password"
          fi
        fi
      else
        echo "Could not create the credential $2." >&2
      fi
      rm -f "$file"
    }

    # Without a password of your own: generate one the first time, and with a
    # tunnel also in place of one you set earlier, which may be short.
    if [ -z "${DEMO_FORM_PASSWORD:-}" ] && { [ ! -e "$done_dir/nlicDemoForm" ] ||
        { [ -n "${TUNNEL_INFO_URL:-}" ] && [ ! -e "$done_dir/generated-form-password" ]; }; }; then
      generated=$(node -e 'console.log(require("crypto").randomBytes(9).toString("base64url"))')
      echo "Password of the example forms: user demo, password $generated"
    fi
    export FORM_PASSWORD="${DEMO_FORM_PASSWORD:-${generated:-}}"

    credential nlicDemoApiKey "NetLicensing demo API Key" netLicensingApi \
      "${NETLICENSING_API_KEY:-}" '{ apiKey: process.env.NETLICENSING_API_KEY || "" }'
    [ -z "${OPENROUTER_API_KEY:-}" ] || credential nlicDemoOpenRouter "NetLicensing demo OpenRouter key" openRouterApi \
      "${OPENROUTER_API_KEY:-}" '{ apiKey: process.env.OPENROUTER_API_KEY }'
    credential nlicDemoForm "NetLicensing demo form password" httpBasicAuth \
      "${FORM_PASSWORD}" '{ user: "demo", password: process.env.FORM_PASSWORD }'
      echo "The example credentials are ready."
  }
  create_credentials &

  for file in /opt/netlicensing/examples/*.json; do
    name=$(basename "$file" .json)
    [ -e "$done_dir/$name" ] && continue
    # The import needs a workflow ID; the examples have none. Keep it short:
    # above 21 characters n8n silently drops what a trigger stores.
    node -e 'const fs = require("fs");
      const [from, to, id] = process.argv.slice(1);
      const workflow = JSON.parse(fs.readFileSync(from));
      for (const node of workflow.nodes) {
        if (node.type.startsWith("@labs64/")) {
          node.credentials = { netLicensingApi: { id: "nlicDemoApiKey", name: "NetLicensing demo API Key" } };
        } else if (node.parameters.nodeCredentialType === "openRouterApi") {
          if (process.env.OPENROUTER_API_KEY) {
            node.credentials = { openRouterApi: { id: "nlicDemoOpenRouter", name: "NetLicensing demo OpenRouter key" } };
          }
        } else if (node.parameters.authentication === "basicAuth") {
          node.credentials = { httpBasicAuth: { id: "nlicDemoForm", name: "NetLicensing demo form password" } };
        }
      }
      fs.writeFileSync(to, JSON.stringify({ ...workflow, id, active: false }));
    ' "$file" "/tmp/$name.json" "example-${name%%_*}"
    if n8n import:workflow --input="/tmp/$name.json"; then
      touch "$done_dir/$name"
    else
      echo "Could not import the example $name." >&2
    fi
  done
fi

# n8n itself has no use for the secrets.
unset NETLICENSING_API_KEY OPENROUTER_API_KEY DEMO_FORM_PASSWORD FORM_PASSWORD

exec /docker-entrypoint.sh "$@"
