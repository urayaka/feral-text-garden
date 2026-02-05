# feral text garden

A static, phone-friendly web artwork.

## Included files
- `index.html` / `style.css` / `app.js` (motion + visuals)
- `words.json` (display data; auto-updated)
- `fetch_words.py` (extract words from Blogger RSS, full history)
- `.github/workflows/update-words.yml` (runs every 6 hours and commits words.json)
- `requirements.txt`
- `README.md`

## Visual spec (implemented)
- Background: `#DDFFDE`
- Text: `#000000`
- Vertical writing
- 9 dendrogram-like trees placed randomly (forest)
- Words grow upward; some fall like leaves and disappear after 8 seconds
- Co-appearance clusters + time-lag attachments (probabilistic)

## Publish (GitHub + Vercel)
1) Create a GitHub repository and upload all files in this folder.
2) Go to https://vercel.com → **New Project** → import your GitHub repo.
3) Framework preset: **Other** (no build command).
4) Deploy → you get a public URL.

## Auto-update words.json from your Blogger (full history)
This repo uses Blogger RSS:
`https://urayaka.blogspot.jp/feeds/posts/default?alt=rss`

GitHub Actions runs every 6 hours and does:
- paginate the feed with `start-index` + `max-results`
- tokenize text with Janome
- rewrite `words.json`
- commit back to the repo

### First run (recommended)
After pushing to GitHub, go to:
**Actions → Update words.json (Blogger full history) → Run workflow**
This will generate the first full `words.json` immediately.

### Notes
- The initial `words.json` in this zip is a placeholder.
  Your first Actions run will replace it with the full-history result.
- If tokens become too many, reduce `CAP` in `.github/workflows/update-words.yml`.

## Local preview
Run a local server (needed for fetch):
```bash
python -m http.server 8000
```
Open:
http://localhost:8000
