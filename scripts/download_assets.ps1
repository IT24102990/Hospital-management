Param()
$ErrorActionPreference = 'Stop'

$assetsBaseUrl = $env:ASSETS_BASE_URL
$dataDir = $env:DATA_DIR
if ([string]::IsNullOrEmpty($dataDir)) { $dataDir = "data" }
if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir | Out-Null }

Write-Host "Checking assets..."

# final_preprocessed_data.csv
if (Test-Path "AI\final_preprocessed_data.csv") {
    Copy-Item -Path "AI\final_preprocessed_data.csv" -Destination "$dataDir\final_preprocessed_data.csv" -ErrorAction SilentlyContinue
}

if (-not (Test-Path "$dataDir\final_preprocessed_data.csv")) {
    if (-not [string]::IsNullOrEmpty($assetsBaseUrl)) {
        $url = "$assetsBaseUrl/final_preprocessed_data.csv"
        Write-Host "Downloading final_preprocessed_data.csv from $url"
        Invoke-WebRequest -Uri $url -OutFile "$dataDir\final_preprocessed_data.csv"
    } else {
        Write-Host "Asset final_preprocessed_data.csv not found. Place it in $dataDir\ or set ASSETS_BASE_URL to download automatically."
    }
}

# dlib wheel
if (Test-Path "Face\dlib-*.whl") {
    Copy-Item -Path (Get-ChildItem -Path Face -Filter "dlib-*.whl" | Select-Object -First 1).FullName -Destination "$dataDir\wheels\" -Force -ErrorAction SilentlyContinue
}

if (-not (Test-Path "$dataDir\wheels")) { New-Item -ItemType Directory -Path "$dataDir\wheels" | Out-Null }
if (-not (Get-ChildItem -Path "$dataDir\wheels" -ErrorAction SilentlyContinue)) {
    if (-not [string]::IsNullOrEmpty($assetsBaseUrl)) {
        $url = "$assetsBaseUrl/dlib-19.24.1-cp310-cp310-win_amd64.whl"
        Write-Host "Attempting to download dlib wheel from $url"
        try { Invoke-WebRequest -Uri $url -OutFile "$dataDir\wheels\dlib-19.24.1-cp310-cp310-win_amd64.whl" } catch { Write-Host "Download failed: $_" }
    } else {
        Write-Host "dlib wheel not found. Place it in $dataDir\wheels\ or set ASSETS_BASE_URL."
    }
}

Write-Host "Asset check complete. Files in $dataDir:"
Get-ChildItem -Recurse -Force $dataDir | Select-Object FullName, Length
