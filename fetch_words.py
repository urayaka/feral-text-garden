#!/usr/bin/env python3
"""
Fetch ALL posts from a Blogger (Blogspot) feed, tokenize Japanese, and write words.json.

Your blog:
  http://urayaka.blogspot.jp/

How it works:
- Blogger feeds are paginated via `start-index` and `max-results`.
- We loop pages until no entries remain.
- We tokenize text with Janome.
- Per artwork spec: pick ALL tokens (drop only pure symbols).

Run (locally):
  BLOG_FEED_URL="https://urayaka.blogspot.jp/feeds/posts/default?alt=rss" python fetch_words.py

GitHub Actions will run this automatically and commit words.json.
"""
import os, re, json, time
from collections import Counter, defaultdict

import feedparser
from janome.tokenizer import Tokenizer

BASE_FEED_URL = os.environ.get("BLOG_FEED_URL", "https://urayaka.blogspot.jp/feeds/posts/default?alt=rss").strip()
OUT_PATH = os.environ.get("OUT_PATH", "words.json")

MAX_RESULTS = int(os.environ.get("MAX_RESULTS", "150"))  # Blogger allows up to ~500, but 150 is safe
CAP = int(os.environ.get("CAP", "20000"))                # cap tokens written to words.json

re_symbol = re.compile(r"^[\W_]+$", re.UNICODE)
tok = Tokenizer(wakati=False)

def normalize(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s)
    s = s.replace("\u3000", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s

def tokens_from_text(text: str):
    out = []
    for t in tok.tokenize(text):
        surface = (t.surface or "").strip()
        if not surface:
            continue
        base = t.base_form if t.base_form != "*" else surface
        base = base.strip()
        if not base:
            continue
        if re_symbol.match(base):
            continue
        out.append(base)
    return out

def page_url(start_index: int) -> str:
    joiner = "&" if "?" in BASE_FEED_URL else "?"
    return f"{BASE_FEED_URL}{joiner}start-index={start_index}&max-results={MAX_RESULTS}"

def entry_timestamp_ms(e) -> int:
    if getattr(e, "published_parsed", None):
        return int(time.mktime(e.published_parsed) * 1000)
    if getattr(e, "updated_parsed", None):
        return int(time.mktime(e.updated_parsed) * 1000)
    return int(time.time() * 1000)

def extract_text(e) -> str:
    parts = []
    if getattr(e, "title", None):
        parts.append(e.title)
    if getattr(e, "summary", None):
        parts.append(e.summary)
    if getattr(e, "content", None) and e.content:
        try:
            parts.append(e.content[0].value)
        except Exception:
            pass
    return normalize(" ".join(parts))

def main():
    freq = Counter()
    last_seen = defaultdict(int)

    start = 1
    total_entries = 0

    while True:
        url = page_url(start)
        d = feedparser.parse(url)
        if d.bozo and not d.entries:
            raise SystemExit(f"Failed to parse feed: {d.bozo_exception}")

        if not d.entries:
            break

        for e in d.entries:
            total_entries += 1
            ts = entry_timestamp_ms(e)
            text = extract_text(e)
            if not text:
                continue
            toks = tokens_from_text(text)
            freq.update(toks)
            for w in set(toks):
                if ts > last_seen[w]:
                    last_seen[w] = ts

        # next page
        start += len(d.entries)
        # polite delay (avoid hammering)
        time.sleep(0.2)

        # safety break if something goes weird
        if total_entries > 20000:
            break

    items = [{"t": w, "freq": int(c), "lastSeen": int(last_seen.get(w, 0))}
             for w, c in freq.most_common()]

    items = items[:CAP]

    out = {"updatedAt": int(time.time()*1000), "items": items}
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)

    print(f"Wrote {OUT_PATH} with {len(items)} tokens from {total_entries} entries.")

if __name__ == "__main__":
    main()
