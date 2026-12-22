#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 3 && "$1" == --vps && $(id -u) == 0 ]] || { echo 'Usage: sudo bash deploy.sh --vps HOST MAINNET_OWNER_WALLET'; exit 2; }
host=$2; owner=$3
[[ "$host" =~ ^[A-Za-z0-9][A-Za-z0-9.-]{2,252}$ && "${host,,}" != *testnet* ]]
[[ "$owner" =~ ^0:[0-9a-fA-F]{64}$ || "$owner" =~ ^[EU]Q[A-Za-z0-9_-]{46}$ ]] || { echo 'Use a Mainnet owner wallet address (EQ/UQ or 0:raw), not a Testnet address'; exit 2; }
sha256sum --quiet -c CONTENTS.sha256
work=$(mktemp -d /opt/glc-terminal-source.XXXXXX)
# Copy only independently pinned files, never .git, env, keys or other local files.
while read -r hash file; do file=${file#\*}; [[ "$file" == ./* && "$file" != *../* ]]; install -D -m 644 "$file" "$work/$file"; done < CONTENTS.sha256
install -m 644 CONTENTS.sha256 "$work/CONTENTS.sha256"
(cd "$work"; GLC_TERMINAL_OWNER="$owner" bash install-mainnet-release.sh --apply "$host")
