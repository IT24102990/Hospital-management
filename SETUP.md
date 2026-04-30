Getting started (clone, keep repo small, and run)
===============================================

Quick checklist (recommended)
- Install Git LFS: `git lfs install`
- Ensure `.venv` is not committed (this repo now contains `.gitignore` to exclude it)
- If your repo already contains `.venv` in history, follow the cleanup steps below.

Clone and fetch LFS objects

```bash
git clone <repo-url>
cd <repo-folder>
git lfs install
git lfs pull --all
```

Create and activate Python virtual environment, install deps, and fetch assets

Windows (PowerShell):

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1  # after running setup script
.
powershell -File .\scripts\setup_env.ps1
```

macOS / Linux:

```bash
bash scripts/setup_env.sh
source .venv/bin/activate
```

What the setup scripts do
- Create `.venv` (if missing) and install `AI/requirements.txt` and `Face/requirements.txt`.
- Copy any existing `AI/final_preprocessed_data.csv` or `Face/dlib-*.whl` into `data/`.
- If `ASSETS_BASE_URL` environment variable is set, scripts will try to download `final_preprocessed_data.csv` and the dlib wheel from that base URL.

If `.venv` is currently tracked in your repo (remove from index)

```bash
# Run locally to remove .venv from the git index (keeps local folder)
git rm -r --cached .venv
git add .gitignore
git commit -m "Remove .venv from repository and add to .gitignore"
git push origin main
```

If you need to purge `.venv` from repository history (dangerous, backup first)

Recommended: use BFG or `git filter-repo`. Example using BFG:

```bash
git clone --mirror https://github.com/your/repo.git repo-mirror.git
cd repo-mirror.git
bfg --delete-folders .venv
git reflog expire --expire=now --all
git gc --prune=now --aggressive
git push --force
```

Notes
- Do NOT commit virtual environments or large dataset/model files. Use `data/` or external storage.
- Consider using Git LFS or DVC for large datasets and model artifacts.
- After a history rewrite (force-push), collaborators must reclone.
