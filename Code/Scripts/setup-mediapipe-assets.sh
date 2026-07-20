#!/usr/bin/env bash
# Code/scripts/setup-mediapipe-assets.sh
#
# Copies the MediaPipe WASM runtime out of node_modules and downloads the
# BlazeFace short-range model, placing both into public/mediapipe/ so the
# app serves them from its own origin instead of jsDelivr / Google Storage.
#
# Run this once after `npm install`, and again any time you bump the
# @mediapipe/tasks-vision version. Wire it into package.json as a
# "postinstall" script (see notes below) so it stays in sync automatically.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_WASM_DIR="$ROOT_DIR/node_modules/@mediapipe/tasks-vision/wasm"
DEST_WASM_DIR="$ROOT_DIR/public/mediapipe/wasm"
DEST_MODEL_DIR="$ROOT_DIR/public/mediapipe/models"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite"
MODEL_DEST="$DEST_MODEL_DIR/blaze_face_short_range.tflite"

echo "── MediaPipe asset setup ─────────────────────────────────────────"

if [ ! -d "$SRC_WASM_DIR" ]; then
  echo "ERROR: $SRC_WASM_DIR not found."
  echo "Did you run 'npm install' first? Is @mediapipe/tasks-vision in package.json?"
  exit 1
fi

mkdir -p "$DEST_WASM_DIR" "$DEST_MODEL_DIR"

echo "→ Copying WASM runtime files..."
cp -v "$SRC_WASM_DIR"/*.js  "$DEST_WASM_DIR/" 2>/dev/null || true
cp -v "$SRC_WASM_DIR"/*.wasm "$DEST_WASM_DIR/" 2>/dev/null || true

if [ -z "$(ls -A "$DEST_WASM_DIR" 2>/dev/null)" ]; then
  echo "ERROR: No files copied — check that $SRC_WASM_DIR contains .js/.wasm files."
  exit 1
fi

# Only fetch the model if it's not already present (avoid re-downloading
# on every install; delete public/mediapipe/models/ to force a refresh).
if [ -f "$MODEL_DEST" ]; then
  echo "→ Model already present at $MODEL_DEST — skipping download."
else
  echo "→ Downloading BlazeFace short-range model (~a few hundred KB)..."
  curl -fL "$MODEL_URL" -o "$MODEL_DEST"
fi

echo "✓ Done. Assets are in:"
echo "    $DEST_WASM_DIR"
echo "    $MODEL_DEST"
echo ""
echo "These are served at runtime from:"
echo "    /mediapipe/wasm/*"
echo "    /mediapipe/models/blaze_face_short_range.tflite"
echo "── Complete ───────────────────────────────────────────────────────"