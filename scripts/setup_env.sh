#!/usr/bin/env bash
set -euo pipefail
echo "Setting up Python virtual environment in .venv"
python -m venv .venv
if [ -f .venv/bin/activate ]; then
  source .venv/bin/activate
elif [ -f .venv/Scripts/activate ]; then
  # Possibly created on Windows under WSL; users can activate manually
  echo "Virtualenv created. On Windows run: .\.venv\Scripts\Activate.ps1 (PowerShell) or .\.venv\Scripts\activate.bat"
fi
python -m pip install --upgrade pip
if [ -f AI/requirements.txt ]; then
  pip install -r AI/requirements.txt
fi
if [ -f Face/requirements.txt ]; then
  pip install -r Face/requirements.txt
fi

echo "Downloading or copying large assets (if needed) into data/"
bash scripts/download_assets.sh

echo "Setup complete. Activate with: source .venv/bin/activate (or PowerShell: .\\.venv\\Scripts\\Activate.ps1)"
