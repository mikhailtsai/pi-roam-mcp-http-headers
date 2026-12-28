#!/usr/bin/env bash
set -euo pipefail

# The Pi test server and the fake MCP endpoint share a temporary test certificate.
cd "$(dirname "$0")/.."
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
export NODE_EXTRA_CA_CERTS="$scratch/cert.pem" TEST_KEY="$scratch/key.pem"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
    -keyout "$TEST_KEY" -out "$NODE_EXTRA_CA_CERTS" -days 1 \
    -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1'
# Test the packaged source outside the SDK's own node_modules tree.
export TEST_PLUGIN="$scratch/pi-roam-mcp-http-headers"
mkdir "$TEST_PLUGIN"
cp ./*.ts ./*.tsx package.json plugin.json "$TEST_PLUGIN/"
node --import @earendil-works/pi-roam/v1/testing/register test/integration.mjs
