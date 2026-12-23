#!/usr/bin/env bash
# ============================================================================
# AI Store — Remote Deploy (VPS produção) — chamado pelo pipeline GitHub Actions
#
# Uso:
#   GIT_TOKEN=<token> bash aistore-remote-deploy.sh <tarball> <sha>
#
# Fluxo: validar entrada → backup DB → sync schema (git fetch sha + prisma db
# push) → seed guard MCP → swap standalone com health-gate → rollback auto.
#
# Layout VPS:
#   /home/aistore/app            — checkout do repo (schema + npm deps)
#   /home/aistore/app/db/prod.db — banco ativo (DATABASE_URL via systemd)
#   aistore.service              — systemd, porta 3000 (nginx → /aistore)
# ============================================================================
set -euo pipefail

TARBALL="${1:?tarball obrigatório}"
SHA="${2:?sha obrigatório}"
APP=/home/aistore/app
DB=/home/aistore/app/db/prod.db
BASE_URL_LOCAL="http://127.0.0.1:3000/aistore/api/health"
TS=$(date +%Y%m%d-%H%M%S)
STAGING="/home/aistore/incoming/standalone-$TS"
LOG="/home/aistore/logs/remote-deploy-$TS.log"
mkdir -p /home/aistore/logs
# Observabilidade server-side: tudo que o runner vê também fica no VPS
exec > >(tee -a "$LOG") 2>&1

echo "════════════════════════════════════════════════════"
echo " Remote Deploy — sha=$SHA — $(date -u +%FT%TZ)"
echo "════════════════════════════════════════════════════"
if [ -n "${GIT_TOKEN:-}" ]; then
  echo "diag: GIT_TOKEN presente len=${#GIT_TOKEN} prefix=${GIT_TOKEN:0:4}…"
else
  echo "diag: GIT_TOKEN AUSENTE (runner não exportou)"
fi

# ── 1. Validação ─────────────────────────────────────────────
[ -f "$TARBALL" ] || { echo "::error::tarball ausente: $TARBALL"; exit 1; }
[ ${#SHA} -eq 40 ] || { echo "::error::sha inválido"; exit 1; }
echo "tarball: $(du -h "$TARBALL" | cut -f1)  sha256=$(sha256sum "$TARBALL" | cut -c1-16)…"

# ── 2. Backup DB (consistente) ───────────────────────────────
mkdir -p /home/aistore/backups
python3 - "$DB" "$TS" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(f"/home/aistore/backups/prod.db.bak-{sys.argv[2]}")
src.backup(dst); dst.close(); src.close()
print("backup ok:", f"/home/aistore/backups/prod.db.bak-{sys.argv[2]}")
PY

# ── 3. Schema sync (checkout do sha + prisma db push) ────────
cd "$APP"
export GIT_TOKEN="${GIT_TOKEN:?GIT_TOKEN obrigatório (exportado pelo runner)}"
if git -c credential.helper='!f() { echo username=x-access-token; echo password=$GIT_TOKEN; }; f' \
    fetch origin "$SHA" --depth=1 2>"$LOG.fetch.err"; then
  echo "fetch OK (autenticado)"
else
  echo "::warning::fetch autenticado falhou — stderr:"
  cat "$LOG.fetch.err" || true
  git fetch origin "$SHA" --depth=1
fi
git cat-file -e "$SHA^{commit}" || { echo "::error::sha não encontrado no remote"; exit 1; }
# Untracked que colidem com tracked do alvo (workflows/artifacts copiados
# manualmente) → backup seletivo antes do checkout forçado
UNTRACKED_BK="/home/aistore/backups/untracked-$TS"
mkdir -p "$UNTRACKED_BK"
git ls-files -o --exclude-standard | while IFS= read -r f; do
  if git cat-file -e "$SHA:$f" 2>/dev/null && [ -f "$f" ]; then
    mkdir -p "$UNTRACKED_BK/$(dirname "$f")"
    cp -p "$f" "$UNTRACKED_BK/$f" || true
  fi
done
git checkout -qf --detach "$SHA"
echo "pinned: $(git log -1 --format='%h %s') (untracked colidentes em $UNTRACKED_BK)"

export DATABASE_URL="$(grep '^DATABASE_URL=' /home/aistore/app/.env.local | cut -d= -f2-)"
export NODE_ENV=production
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"
# Prepare script (husky) roda git num checkout de outro usuário → falha como
# root. HUSKY=0 pula hooks de dev; safe.directory neutraliza dubious ownership.
export HUSKY=0
git config --global --add safe.directory /home/aistore/app 2>/dev/null || true
# NODE_ENV=production faz o npm 10 omitir devDeps (omit=dev) → prepare
# (husky, devDep) falharia com exit 127. --include=dev garante a árvore
# completa: o servidor precisa de prisma (generate/push); o runner entrega
# o tarball pré-construído.
npm ci --include=dev --no-audit --no-fund 2>&1 | tail -2
npx prisma generate 2>&1 | tail -1
npx prisma db push --skip-generate 2>&1 | tail -2

# ── 4. Seed guard MCP (proveniência python-mcp p/ health sweep) ──
python3 - "$DB" <<'PY'
import sqlite3, sys
cn = sqlite3.connect(sys.argv[1])
n = cn.execute("SELECT COUNT(*) FROM McpPackage").fetchone()[0]
if n == 0:
    import os
    for p in ("/home/aistore/seed/populate.sql", "/tmp/populate.sql"):
        if os.path.exists(p):
            cn.executescript(open(p, encoding="utf-8").read())
            print(f"seed aplicado de {p}")
            break
else:
    print(f"McpPackage já semeado: {n}")
# classificação por comando (idempotente) para o cron de health (source=python-mcp)
cur = cn.execute("UPDATE McpPackage SET source='python-mcp' WHERE command LIKE 'python %' AND source <> 'python-mcp'")
cn.commit()
print(f"reclassificados para python-mcp: {cur.rowcount}")
n2 = cn.execute("SELECT COUNT(*) FROM McpPackage").fetchone()[0]
t2 = cn.execute("SELECT COUNT(*) FROM McpTool").fetchone()[0]
cn.close()
print(f"catálogo: McpPackage={n2} McpTool={t2}")
PY

# ── 5. Extração do standalone ────────────────────────────────
rm -rf "$STAGING"
mkdir -p "$STAGING"
tar xzf "$TARBALL" -C "$STAGING"
[ -f "$STAGING/server.js" ] || { echo "::error::server.js ausente no tarball"; exit 1; }
echo "standalone extraído: $(find "$STAGING" -type f | wc -l) arquivos"

# ── 6. Swap com health-gate + rollback ───────────────────────
OLD="$APP/.next/standalone.old-$TS"
chown -R aistore:aistore "$STAGING"
systemctl stop aistore
rm -rf "$OLD"
mv "$APP/.next/standalone" "$OLD"
mv "$STAGING" "$APP/.next/standalone"
systemctl start aistore

rollback() {
  echo "ROLLBACK: restaurando standalone anterior"
  systemctl stop aistore || true
  rm -rf "$APP/.next/standalone"
  mv "$OLD" "$APP/.next/standalone"
  systemctl start aistore
  sleep 5
  curl -sf -m 10 "$BASE_URL_LOCAL" >/dev/null && echo "rollback OK" || echo "ATENÇÃO: health falha mesmo após rollback"
}
trap rollback ERR

OK=0
for i in $(seq 1 30); do
  sleep 2
  if curl -sf -m 8 "$BASE_URL_LOCAL" | grep -q '"status":"ok"'; then OK=1; break; fi
  echo "  aguardando health... ($i/30)"
done
[ "$OK" = "1" ] || { echo "::error::health não subiu"; false; }
trap - ERR

BUILD_ID=$(cat "$APP/.next/standalone/.next/BUILD_ID" 2>/dev/null || echo "?")
echo "health OK — BUILD_ID=$BUILD_ID"

# ── 7. Verificação ───────────────────────────────────────────
echo -n "/api/mcp total: "
curl -s -m 10 "http://127.0.0.1:3000/aistore/api/mcp?limit=200" | python3 -c "import sys,json;print(json.load(sys.stdin).get('total'))"
echo -n "home (trailing slash → 308 esperado): "
curl -s -o /dev/null -w "HTTP %{http_code}\n" -m 10 "http://127.0.0.1:3000/aistore/"
rm -rf "$OLD"
echo "════════════════════════════════════════════════════"
echo " DEPLOY REMOTO CONCLUÍDO — BUILD_ID=$BUILD_ID"
echo "════════════════════════════════════════════════════"
