"""Изображения персонажей для карточек (public/chars/art) из открытых источников — Wikimedia Commons.

Берём только файлы со свободной лицензией (CC0, Public domain, CC BY, CC BY-SA) и сохраняем автора,
лицензию и ссылку на страницу файла в public/chars/art-credits.json — подпись показывается на сайте.
Сначала ищем оригинальное изображение (иллюстрация, обложка в общественном достоянии), если такого
нет — свободное фото косплея. Запускается в GitHub Actions (там есть доступ в интернет).

Вход:  scripts/art_sources.json — {id: {"q": "запрос", "must": ["слово"], "prefer": ["слово"], "file": "File:… (необязательно)"}}
Выход: public/chars/art/<id>.jpg, public/chars/art.json, public/chars/art-credits.json, scripts/art_log.txt
"""
import json, os, re, sys, time, urllib.parse, urllib.request
from io import BytesIO

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from commons_photos import get, has_word, strip, OK_LICENSES, BAD_WORDS, UA  # noqa: E402

OUT = "public/chars/art"
LOG = []


def log(msg):
    print(msg)
    LOG.append(msg)


def info(titles):
    res = get({"action": "query", "titles": "|".join(titles), "prop": "imageinfo|categories",
               "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 900, "cllimit": "max", "clshow": "!hidden"})
    return res.get("query", {}).get("pages", [])


def candidates(spec):
    if spec.get("file"):
        titles = [spec["file"]]
    else:
        res = get({"action": "query", "list": "search", "srsearch": spec["q"], "srnamespace": 6, "srlimit": 50})
        titles = [h["title"] for h in res.get("query", {}).get("search", []) if re.search(r"\.(jpe?g|png)$", h["title"], re.I)]
    must = [m.lower() for m in spec.get("must", [])]
    prefer = [p.lower() for p in spec.get("prefer", [])]
    out = []
    for i in range(0, len(titles), 20):
        for page in info(titles[i:i + 20]):
            cats = " ".join(c["title"] for c in page.get("categories", [])).lower()
            text = page["title"].lower() + " " + cats
            if must and not spec.get("file") and not any(has_word(text, m) for m in must):
                continue
            ii = (page.get("imageinfo") or [{}])[0]
            meta = ii.get("extmetadata", {})
            lic = strip(meta.get("LicenseShortName", {}).get("value"))
            desc = strip(meta.get("ImageDescription", {}).get("value"))
            if not OK_LICENSES.match(lic) or "nc" in lic.lower() or "nd" in lic.lower():
                continue
            if BAD_WORDS.search(page["title"] + " " + desc):
                continue
            w, h = ii.get("width", 0), ii.get("height", 0)
            if w < 300 or h < 300:
                continue
            score = sum(3 for p in prefer if p in text) + (0 if "cosplay" in text else 2) + (h >= w * 0.9)
            out.append({"title": page["title"], "thumb": ii.get("thumburl") or ii.get("url"), "page": ii.get("descriptionurl"),
                        "author": strip(meta.get("Artist", {}).get("value"))[:80] or "Автор не указан", "license": lic,
                        "kind": "cosplay" if "cosplay" in text else "art", "score": score})
    out.sort(key=lambda c: -c["score"])
    return out


def save(cid, c):
    data = urllib.request.urlopen(urllib.request.Request(c["thumb"], headers={"User-Agent": UA}), timeout=40).read()
    im = Image.open(BytesIO(data)).convert("RGB")
    w, h = im.size
    if w > h * 0.8:  # широкий кадр: центр 4:5
        nw = int(h * 0.8)
        im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
        w = nw
    th = int(w * 5 / 4)
    if h > th:
        top = int((h - th) * 0.15)
        im = im.crop((0, top, w, top + th))
    im.thumbnail((720, 900))
    im.save(os.path.join(OUT, f"{cid}.jpg"), "JPEG", quality=82, optimize=True, progressive=True)


def main():
    specs = json.load(open("scripts/art_sources.json", encoding="utf-8"))
    only = set(sys.argv[1:])
    art_path, cred_path = "public/chars/art.json", "public/chars/art-credits.json"
    art = set(json.load(open(art_path, encoding="utf-8")))
    credits = json.load(open(cred_path, encoding="utf-8")) if os.path.exists(cred_path) else {}
    for cid, spec in specs.items():
        if only and cid not in only:
            continue
        log(f"{cid}: {spec.get('file') or spec['q']}")
        cands = candidates(spec)
        for c in cands[:10]:
            log(f"  кандидат [{c['score']}] {c['kind']} {c['title']} — {c['license']}, {c['author']}")
        done = False
        for c in cands[:6]:
            try:
                save(cid, c)
                credits[cid] = {k: c[k] for k in ("title", "page", "author", "license", "kind")}
                art.add(cid)
                log(f"  ✓ {c['title']}")
                done = True
                break
            except Exception as e:  # noqa: BLE001
                log(f"  ошибка: {e}")
        if not done:
            log("  — свободного изображения не нашлось")
        time.sleep(0.5)
    json.dump(sorted(art), open(art_path, "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(credits, open(cred_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    open("scripts/art_log.txt", "w", encoding="utf-8").write("\n".join(LOG) + "\n")


if __name__ == "__main__":
    main()
