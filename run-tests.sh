#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ -s mainnet-identity.json ]] || { echo 'Generate approved local fixture from mainnet-identity-proposal.json for sandbox tests only.' >&2; exit 1; }
node --test --test-concurrency=1 reward-withdrawal.test.mjs canonical-security.test.mjs governance.test.mjs miniapp/ui-integration.test.mjs miniapp/signing-regression.test.mjs miniapp/terminal-stage3.test.mjs automation-recovery.test.mjs dex-reconcile.test.mjs terminal-http.test.mjs mainnet-v4-signer.test.mjs miniapp/locale.test.mjs
