Set-StrictMode -Version Latest
Write-Host "Creating virtual environment .venv (if missing)"
python -m venv .venv
if (Test-Path ".\.venv\Scripts\Activate.ps1") {
    Write-Host "To activate the virtualenv:"
    Write-Host "  PowerShell: .\\.venv\\Scripts\\Activate.ps1"
}
Write-Host "Upgrading pip and installing requirements"
.\.venv\Scripts\python.exe -m pip install --upgrade pip
if (Test-Path "AI\requirements.txt") {
    .\.venv\Scripts\python.exe -m pip install -r AI\requirements.txt
}
if (Test-Path "Face\requirements.txt") {
    .\.venv\Scripts\python.exe -m pip install -r Face\requirements.txt
}

Write-Host "Running download_assets.ps1 to fetch large files into data/"
powershell -ExecutionPolicy Bypass -File .\scripts\download_assets.ps1

Write-Host "Setup complete. Activate the environment before running Python scripts: .\\.venv\\Scripts\\Activate.ps1"
