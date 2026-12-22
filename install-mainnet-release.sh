#!/usr/bin/env bash
# Requires the separately reviewed mainnet-identity.json; creates NO live contracts itself.
set -euo pipefail
cd "$(dirname "$0")"
sha256sum --quiet -c CONTENTS.sha256
[[ "$(id -u)" == 0 && $# == 2 && "$1" == --apply ]] || { echo 'Usage (root): --apply EXACT_MAINNET_HTTPS_HOST';exit 2; }
host=$2
[[ "$host" =~ ^[A-Za-z0-9][A-Za-z0-9.-]{2,252}$ && "${host,,}" != *testnet* ]]
test ! -e mainnet-identity.json
test ! -e candidate.json
# No financial policy is assumed from a command to install software.
echo 'Isolated deployment only; previous Vault remains unchanged. Independent audit and migration review are required before public launch.'
echo 'Proposed Mainnet constants: minimum withdrawal 5000 GLC, initial limit 5000 GLC per UTC day (governed); Gas Pool 0.2 TON per admission; bounded reimbursement of successful service operations from credited pool; changing stake threshold ±25% per 30 days; simple majority; proposal fee 1 GLC goes to GLCIP reserve; calendar UTC year; unclaimed terminal allocations stay in Vault and refunds follow existing rules.'
echo "PoF stake, including the 20 GLC verification grant, returns to its owner; protocol fee sweep sends only to the pinned treasury. No admin payout attestation."
read -rp 'Confirm these policies and refund rules [type APPROVE]: ' approval
[[ "$approval" == APPROVE ]] || { echo 'Policy not approved; no changes';exit 1; }
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
const x=JSON.parse(readFileSync('mainnet-identity-proposal.json'));
writeFileSync('mainnet-identity.json',JSON.stringify({...x,policyApproved:true,refundsApproved:true},null,2)+'\n',{flag:'wx'});
JS
# No fallback, no old credentials or configuration.
dst=/opt/glc/glc-v2-mainnet-complete-candidate
cfg=/etc/glc-v2-mainnet-complete-candidate
svc=glc-v2-mainnet-complete-candidate.service
unit=/etc/systemd/system/$svc
for f in "$dst" "$cfg" "$unit"; do [[ ! -e "$f" && ! -L "$f" ]] || { echo "Existing path $f; no overwrite"; exit 1; };done
! ss -lntH | awk '{print $4}' | grep -Eq '(^|:)3208$'
[[ -d node_modules ]] || npm ci --include=dev --ignore-scripts
npm audit --omit=dev --audit-level=high
node candidate-release.mjs --build
# Make a fresh read-only probe; compare all derived and code pins before exposing the deployment UI.
read -rsp 'Dedicated Mainnet TON Center RPC key (hidden): ' key
echo
[[ -n "$key" ]]
trap 'unset key TONCENTER_MAINNET_API_KEY' EXIT
export TONCENTER_MAINNET_API_KEY="$key"
[[ ! -e mainnet-observed.json ]] || mv mainnet-observed.json "mainnet-observed.previous.$(date +%s).json"
node probe-mainnet.mjs "$(node -p 'require("./candidate.json").master')"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const o=JSON.parse(readFileSync('mainnet-observed.json')),p=JSON.parse(readFileSync('mainnet-identity.json')),c=JSON.parse(readFileSync('candidate.json'));
for(const k of ['master','masterCodeHash','walletCodeHash'])assert.equal(o[k],p[k]);
assert.equal(o.derivedVault,c.vault);assert.equal(o.derivedGovernance,c.governance);
assert.equal(o.derivedWallet,c.wallet);assert.equal(o.derivedCustody,c.custody);assert.equal(o.decimals,9);
assert(o.walletDerivationMatches&&o.sandboxTransfer&&o.foreignIssuerRejected);
JS
node node_modules/vite/bin/vite.js build --config miniapp/vite.config.mjs
bash run-tests.sh
GLC_TEST_LANG=ru node miniapp/render-smoke.mjs
GLC_TEST_LANG=en node miniapp/render-smoke.mjs
install -d -m 755 "$dst"
install -d -m 700 "$cfg"
# Copy only release code and immutable pins, not secrets, local probes or fixtures.
tar --exclude=node_modules --exclude='mainnet-observed*' --exclude='sandbox-*' --exclude='mainnet-wallet-observed.json' --exclude='*.test.mjs' --exclude=LOCAL-TEST-REPORT.txt -cf - . | tar -xf - -C "$dst"
find "$dst" -type d -exec chmod 755 {} +
find "$dst" -type f -exec chmod 644 {} +
cp -a node_modules "$dst/"
# Runtime manifest covers exactly the deployed public runtime, not omitted sandbox tests.
(cd "$dst"; find . -path ./node_modules -prune -o -type f ! -name CONTENTS.sha256 -print0 | sort -z | xargs -0 sha256sum > CONTENTS.sha256; sha256sum --quiet -c CONTENTS.sha256)
(umask 077; printf '%s\n' "$key" > "$cfg/mainnet-rpc-key")
unset key TONCENTER_MAINNET_API_KEY
terminal_owner=${GLC_TERMINAL_OWNER:-$(node -p 'require("./candidate.json").admin')}
node "$dst/terminal-instance.mjs" --init "$terminal_owner" "$cfg/terminal-identity"
nodebin=$(command -v node)
cat > "$unit" <<UNIT
[Unit]
Description=GoodLuckCoin PoF V2 Mainnet isolated Mini App
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
DynamicUser=yes
WorkingDirectory=$dst
Environment=GLC_STAGE3_ORIGIN=https://$host/v2-mainnet-complete/
Environment=GLC_TERMINAL_PORT=3208
LoadCredential=mainnet-rpc-key:$cfg/mainnet-rpc-key
LoadCredential=terminal-identity:$cfg/terminal-identity
ExecStart=$nodebin $dst/mainnet-service-entry.mjs
Restart=on-failure
RestartSec=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now "$svc"
for i in $(seq 1 60);do if curl -fsS --max-time 2 http://127.0.0.1:3208/ >/dev/null 2>&1;then break;fi;sleep 1;done
curl -fsS --max-time 60 http://127.0.0.1:3208/api/bot-status
python3 nginx-mainnet-route.py install "$host"
curl -fsS --max-time 60 "https://$host/v2-mainnet-complete/api/bot-status"
echo "MAINNET_DEPLOYMENT_UI_READY https://$host/v2-mainnet-complete/"
echo "Register this terminal with its own owner wallet; existing canonical contracts are reused. No live transaction sent."
echo "Automation is not enabled; a separate sender credential and budget review are required."
