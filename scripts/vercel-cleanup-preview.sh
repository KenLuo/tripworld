#!/usr/bin/env bash
# 刪除指定分支在 Vercel 上的所有預覽部署（正式部署不動）。
# 用法：scripts/vercel-cleanup-preview.sh <分支名稱>
# 需要環境變數 VERCEL_TOKEN、VERCEL_ORG_ID、VERCEL_PROJECT_ID。
# 不用 Vercel CLI：本專案的權杖範圍只限團隊，CLI 啟動時查個人帳號與團隊會失敗
# （Could not retrieve Project Settings），直接呼叫 API 則可以（2026-12-10 確認）。
BRANCH="${1:?需要分支名稱}"
set -euo pipefail
base="https://api.vercel.com"
auth=(-H "Authorization: Bearer $VERCEL_TOKEN")

# 依建立時間往回分頁，掃過最近的預覽部署，以 meta.githubCommitRef 比對分支。
ids=()
scanned=0
until_ts=""
for page in $(seq 1 30); do
  url="$base/v6/deployments?projectId=$VERCEL_PROJECT_ID&teamId=$VERCEL_ORG_ID&target=preview&limit=100"
  [ -n "$until_ts" ] && url="$url&until=$until_ts"
  resp=$(curl -sS --fail-with-body "${auth[@]}" "$url")
  n=$(echo "$resp" | jq '.deployments | length')
  scanned=$((scanned + n))
  mapfile -t found < <(echo "$resp" | jq -r --arg b "$BRANCH" \
    '.deployments[] | select(.target != "production" and .meta.githubCommitRef == $b) | .uid')
  ids+=("${found[@]}")
  until_ts=$(echo "$resp" | jq -r '.pagination.next // empty')
  [ -z "$until_ts" ] && break
done
echo "掃過 $scanned 個預覽部署。"

if [ "${#ids[@]}" -eq 0 ]; then
  echo "分支 $BRANCH 沒有預覽部署，略過。"
  exit 0
fi

echo "分支 $BRANCH 共 ${#ids[@]} 個預覽部署，刪除中。"
for id in "${ids[@]}"; do
  curl -sS --fail-with-body -X DELETE "${auth[@]}" "$base/v13/deployments/$id?teamId=$VERCEL_ORG_ID" >/dev/null
  echo "  已刪除 $id"
done
echo "已刪除 ${#ids[@]} 個預覽部署。"
