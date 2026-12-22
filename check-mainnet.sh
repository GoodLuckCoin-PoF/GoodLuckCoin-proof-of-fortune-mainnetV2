#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sha256sum --quiet -c CONTENTS.sha256
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 ]] || { echo 'Node.js 24 required'; exit 1; }
[[ ! -e mainnet-identity.json && ! -e candidate.json ]] || { echo 'Use a fresh extraction for preflight'; exit 1; }
echo '=== Existing services (read-only) ==='
systemctl show glc-mainnet -p WorkingDirectory -p MainPID -p FragmentPath || true
systemctl is-active glc-mainnet glc-v2-telegram glc-v2-round-automation glc-v2-mainnet-telegram || true
echo '=== Existing HTTPS hosts (read-only) ==='
nginx -T 2>/dev/null | grep -E '^ *server_name ' | sort -u || true
echo '=== Candidate public master addresses from running mainnet process ==='
pid=$(systemctl show glc-mainnet -p MainPID --value || true)
python3 - "$pid" <<'PY'
import os,re,sys
pid=sys.argv[1]
if not pid.isdigit() or int(pid)<=1: sys.exit(0)
try: data=open('/proc/'+pid+'/environ','rb').read().split(b'\0')
except OSError: sys.exit(0)
for item in data:
 k,_,v=item.partition(b'=')
 if re.fullmatch(rb'(?:[A-Z0-9_]*(?:JETTON_MASTER|GLC_MASTER|TOKEN_MASTER|STAGE2_MASTER)(?:_ADDRESS)?|JETTON_ADDRESS)',k) and re.fullmatch(rb'(?:0:[0-9a-fA-F]{64}|[A-Za-z0-9_-]{48})',v):
  print(k.decode(),v.decode())
PY
if [[ "${1:-}" == --probe ]]; then
 [[ $# == 2 ]] || { echo 'Usage: --probe PUBLIC_MAINNET_JETTON_MASTER'; exit 2; }
 if [[ ! -d node_modules ]]; then npm ci --include=dev --ignore-scripts; fi
 read -rsp 'Mainnet TON Center RPC key (optional, Enter for public RPC): ' key
 echo
 trap 'unset key TONCENTER_MAINNET_API_KEY' EXIT
 export TONCENTER_MAINNET_API_KEY="$key"
 unset key
 node probe-mainnet.mjs "$2"
elif [[ "${1:-}" != --discover || $# != 1 ]]; then
 echo 'Usage: --discover | --probe PUBLIC_MAINNET_JETTON_MASTER';exit 2
fi
echo 'NO_TRANSACTION_SENT; EXISTING_SERVICES_UNCHANGED'
