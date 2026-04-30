#!/usr/bin/env bash
set -euo pipefail
ASSETS_BASE_URL="${ASSETS_BASE_URL:-}"
DATA_DIR="${DATA_DIR:-data}"
mkdir -p "$DATA_DIR"

echo "Checking assets..."

# final_preprocessed_data.csv
if [ -f "AI/final_preprocessed_data.csv" ]; then
  cp -n AI/final_preprocessed_data.csv "$DATA_DIR/"
fi

if [ ! -f "$DATA_DIR/final_preprocessed_data.csv" ]; then
  if [ -n "$ASSETS_BASE_URL" ]; then
    echo "Downloading final_preprocessed_data.csv from $ASSETS_BASE_URL"
    curl -fSL "$ASSETS_BASE_URL/final_preprocessed_data.csv" -o "$DATA_DIR/final_preprocessed_data.csv"
  else
    echo "Asset final_preprocessed_data.csv not found. Place it in $DATA_DIR/ or set ASSETS_BASE_URL to download automatically."
  fi
fi

# dlib wheel (Face/)
mkdir -p "$DATA_DIR/wheels"
if ls Face/dlib-*.whl 1> /dev/null 2>&1; then
  cp -n Face/dlib-*.whl "$DATA_DIR/wheels/" || true
fi

if [ -z "$(ls -A $DATA_DIR/wheels 2>/dev/null || true)" ]; then
  if [ -n "$ASSETS_BASE_URL" ]; then
    echo "Attempting to download dlib wheel from $ASSETS_BASE_URL"
    curl -fSL "$ASSETS_BASE_URL/dlib-19.24.1-cp310-cp310-win_amd64.whl" -o "$DATA_DIR/wheels/dlib-19.24.1-cp310-cp310-win_amd64.whl" || true
  else
    echo "dlib wheel not found. Place it in $DATA_DIR/wheels/ or set ASSETS_BASE_URL."
  fi
fi

echo "Asset check complete. Files in $DATA_DIR:"
ls -la "$DATA_DIR" || true
