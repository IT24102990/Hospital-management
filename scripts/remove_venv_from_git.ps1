if (Test-Path ".venv") {
    git rm -r --cached .venv -f
    Write-Host ".venv removed from git index. Run the following to finish:"
    Write-Host "  git add .gitignore"
    Write-Host "  git commit -m 'Remove .venv and ignore'"
    Write-Host "  git push origin main"
} else {
    Write-Host ".venv not found in the working tree."
}
