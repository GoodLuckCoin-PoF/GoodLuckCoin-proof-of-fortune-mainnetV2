#!/usr/bin/env bash
# Run only AFTER new canonical contracts are deployed, audited and funded.
set -euo pipefail
cd "$(dirname "$0")"
sha256sum --quiet -c CONTENTS.sha256
[[ $(id -u) == 0 && $# == 1 && "$1" == --apply ]]
dst=/opt/glc/glc-v2-mainnet-complete-candidate
cfg=/etc/glc-v2-mainnet-complete-candidate
svc=glc-v2-mainnet-complete-automation.service
unit=/etc/systemd/system/$svc
[[ ! -e "$unit" && ! -e "$cfg/automation-mnemonic" ]]
systemctl is-active --quiet glc-v2-mainnet-complete-candidate
curl -fsS --max-time 60 http://127.0.0.1:3208/api/bot-status | node --input-type=module -e '
import {readFileSync} from "node:fs";import {RELEASE_PIN as p} from "./mainnet-release-pin.mjs";const s=JSON.parse(readFileSync(0,"utf8"));if(!s.ready||s.network!=="mainnet"||s.vault!==p.vault||s.governance!==p.governance||s.master!==p.master)throw Error("New canonical contracts not ready");'
read -rp 'Dedicated active Mainnet V4R2 wallet (friendly address): ' wallet
[[ "$wallet" =~ ^[A-Za-z0-9_-]{48}$ ]]
read -rp 'Approved cumulative ATTACHMENT cap in nanoTON (not actual fees; 1 TON = 1000000000): ' cap
[[ "$cap" =~ ^[1-9][0-9]{0,11}$ && "$cap" -le 200000000000 ]]
read -rp 'Independent audit, migration and sender budget approved? Type ENABLE: ' approve
[[ "$approve" == ENABLE ]]
read -rsp 'Dedicated wallet mnemonic (hidden, never paste into chat): ' secret
echo
trap 'unset secret; if [[ -z "${installed:-}" ]];then systemctl disable --now "$svc" 2>/dev/null || true;rm -f "$unit" "$cfg/automation-mnemonic";systemctl daemon-reload;fi' EXIT
(umask 077;printf '%s\n' "$secret" > "$cfg/automation-mnemonic")
unset secret
nodebin=$(command -v node)
cat > "$unit" <<UNIT
[Unit]
Description=GoodLuckCoin V2 Mainnet permissionless sender
After=network-online.target glc-v2-mainnet-complete-candidate.service
Wants=network-online.target
[Service]
Type=simple
DynamicUser=yes
WorkingDirectory=$dst
StateDirectory=glc-v2-mainnet-complete-automation
StateDirectoryMode=0700
Environment=GLC_MAINNET_AUTOMATION_APPROVED=yes
Environment=GLC_AUTOMATION_WALLET=$wallet
Environment=GLC_AUTOMATION_TOTAL_NANOTON=$cap
LoadCredential=mainnet-rpc-key:$cfg/mainnet-rpc-key
LoadCredential=automation-mnemonic:$cfg/automation-mnemonic
ExecStartPre=$nodebin $dst/round-automation-cli.mjs --preflight
ExecStart=$nodebin $dst/round-automation-cli.mjs --send
Restart=no
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
# Persist credentials/journal even on start failure: inspect before retrying.
installed=yes
systemctl enable --now "$svc"
sleep 5
systemctl is-active "$svc"
echo MAINNET_SENDER_STARTED
