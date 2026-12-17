#!/usr/bin/env bash
# 生成 Phase 0 POC 用的 60 秒测试视频（H.264 + AAC，带计时器和音轨）。
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="pocs/sync-danmaku/public/media/demo.mp4"
mkdir -p "$(dirname "$OUT")"
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=60" \
  -f lavfi -i "sine=frequency=440:duration=60" \
  -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p \
  -c:a aac -b:a 64k -movflags +faststart \
  "$OUT"
ls -lh "$OUT"
