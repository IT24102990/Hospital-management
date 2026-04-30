#!/usr/bin/env bash
set -euo pipefail
if [ -d ".venv" ]; then
  git rm -r --cached .venv || true
  echo ".venv removed from git index. Now run:"
  echo "  git add .gitignore"
  echo "  git commit -m 'Remove .venv and ignore'"
  echo "  git push origin main"
else
  echo ".venv directory not found in working tree. Nothing to remove."
fi
