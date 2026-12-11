#!/usr/bin/env bash
# Creates the Agent Inspector demo cluster: kind + shop workload + Prometheus/Tempo/Grafana + read-only MCP server.
# Idempotent: re-running rebuilds the two local images and re-applies the manifests.
# Every kubectl call is pinned to --context kind-agent-inspector so other clusters are never touched.
set -euo pipefail
cd "$(dirname "$0")/.."

CLUSTER=agent-inspector
CTX="kind-$CLUSTER"
k() { kubectl --context "$CTX" "$@"; }

need() { command -v "$1" >/dev/null || { echo "Missing $1. Install it first (see README → Prerequisites)."; exit 1; }; }
need docker; need kind; need kubectl; need node

if ! kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  echo "→ Creating kind cluster $CLUSTER"
  kind create cluster --name "$CLUSTER" --config k8s/kind-config.yaml
  echo "  (kind switched your current kubectl context to $CTX; switch back with: kubectl config use-context <previous>)"
fi

echo "→ Building images"
docker build -t shop-demo:dev k8s/apps
npm run build:inspector >/dev/null
docker build -t inspector-mcp:dev agent-inspector

echo "→ Loading local images into the node (one at a time)"
for img in shop-demo:dev inspector-mcp:dev; do kind load docker-image "$img" --name "$CLUSTER"; done

echo "→ Applying manifests"
k apply -f k8s/manifests/00-namespaces.yaml
k apply -f k8s/manifests/

echo "→ Restarting local-image workloads so they pick up the rebuilt images"
k -n shop rollout restart deploy/checkout deploy/payments deploy/loadgen >/dev/null
k -n agent-system rollout restart deploy/inspector-mcp >/dev/null

echo "→ Waiting for rollouts"
for d in shop/payments shop/checkout shop/loadgen agent-system/inspector-mcp observability/prometheus observability/tempo observability/grafana; do
  k -n "${d%/*}" rollout status "deploy/${d#*/}" --timeout=300s
done

cat <<EOF

Cluster ready.
  MCP server   http://127.0.0.1:18080/mcp   (read-only tools, namespace shop)
  Prometheus   http://127.0.0.1:19090
  Grafana      http://127.0.0.1:13000       (dashboard: Agent Inspector)
  Tempo        http://127.0.0.1:13200

Give the load generator ~2 minutes to build up the latency, then:
  npm run inspector     # agent runtime on 127.0.0.1:4200
  npm run dev           # slides + Agent Inspector on http://localhost:3000
EOF
