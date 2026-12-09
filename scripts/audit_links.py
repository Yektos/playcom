#!/usr/bin/env python3
"""playcom link denetimi — katalogdaki her oyun URL'sini paralel olarak kontrol eder.
Yeniden çalıştırılabilir: python3 scripts/audit_links.py
Çıktı: data/link-audit.json (aynı şema, genişletilmiş alanlarla)."""
import json, sys, time, datetime
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse
import requests

CATALOG = "data/catalog.json"
OUT = "data/link-audit-final.json"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,*/*;q=0.8", "Range": "bytes=0-2047"}
TIMEOUT = 18
WORKERS = 24

IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico")

def check(game):
    url = game["url"]
    rec = {"id": game["s"], "name": game.get("n", game["s"]), "url": url,
           "status": None, "reachable": False, "embed": bool(game.get("embed")),
           "reason": "", "finalUrl": url, "contentType": "", "kind": "site"}
    # Yerel oyunlar (playcom Unity adaptörü) ağ denetimine girmez; her zaman erişilebilir.
    if url.startswith(("./", "../", "/")):
        rec.update(kind="local", reachable=True, embed=True,
                   reason="Yerel oyun (playcom Unity adaptörü); ağ denetimi gerektirmez.")
        return rec
    if any(urlparse(url).path.lower().endswith(e) for e in IMAGE_EXT):
        rec["kind"] = "image"
        rec["reason"] = "URL bir görsel dosyası; oynanabilir oyun sayfası değil."
        return rec
    try:
        r = requests.get(url, headers=UA, timeout=TIMEOUT, allow_redirects=True, stream=True)
        rec["status"] = r.status_code
        rec["finalUrl"] = r.url
        rec["contentType"] = r.headers.get("Content-Type", "")[:80]
        body = r.raw.read(2048, decode_content=True) if r.raw else b""
        r.close()
        ct = rec["contentType"].lower()
        if ct.startswith("image/"):
            rec["kind"] = "image"; rec["reason"] = f"Sunucu görsel döndürüyor ({ct}); oyun değil."
        elif r.status_code < 400:
            rec["reachable"] = True
            # 200 ama HTML bile değilse (ör. düz metin hata sayfası) yine de sorun say
            if ct and not any(t in ct for t in ("text/", "application/", "octet-stream")):
                rec["reachable"] = False
                rec["reason"] = f"Beklenmeyen içerik türü: {ct}"
        else:
            rec["reason"] = f"HTTP {r.status_code}"
    except requests.exceptions.SSLError as e:
        rec["reason"] = f"TLS hatası: {str(e)[:90]}"
    except requests.exceptions.ConnectionError as e:
        rec["reason"] = f"Bağlantı hatası: {str(e)[:90]}"
    except requests.exceptions.Timeout:
        rec["reason"] = "Zaman aşımı (18 sn)"
    except Exception as e:
        rec["reason"] = f"{type(e).__name__}: {str(e)[:90]}"
    return rec

def main():
    cat = json.load(open(CATALOG))
    print(f"Denetleniyor: {len(cat)} oyun, {WORKERS} paralel...")
    t0 = time.time()
    results, done = {}, 0
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(check, g): g for g in cat}
        for f in as_completed(futs):
            r = f.result(); results[r["id"]] = r; done += 1
            if done % 100 == 0:
                print(f"  {done}/{len(cat)} ({time.time()-t0:.0f} sn)")
    # Timeout'lari 45 sn ile bir kez daha dene (yavas siteler olu sanilmasin)
    timeouts = [r for r in results.values() if not r["reachable"] and r["status"] is None and "Zaman" in r["reason"]]
    if timeouts:
        print(f"\n{len(timeouts)} zaman asimi 45 sn ile yeniden deneniyor...")
        def retry(r):
            try:
                resp = requests.get(r["url"], headers=UA, timeout=45, allow_redirects=True, stream=True)
                ct = resp.headers.get("Content-Type", ""); code = resp.status_code; resp.close()
                if code < 400:
                    r.update(reachable=True, status=code, contentType=ct[:80],
                             reason="Yavas site; 45 sn tekrar denemesinde yanit verdi.")
            except Exception:
                pass
            return r
        with ThreadPoolExecutor(max_workers=8) as ex:
            list(ex.map(retry, timeouts))
        print(f"  yeniden deneme sonrasi hala olu: {sum(1 for r in timeouts if not r['reachable'])}")

    ordered = [results[g["s"]] for g in cat]
    dead = [r for r in ordered if not r["reachable"]]
    out = {
        "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source": "https://github.com/Yektos/playcom",
        "total": len(ordered), "reachable": len(ordered) - len(dead), "removed": 0,
        "method": ("Paralel HTTP GET (kısmi, 2 KB, yönlendirme takipli). HTTP erişimi oynanabilirlik kanıtı değildir. "
                   "Görsel dosyası dönen URL'ler oyun sayılmaz. Erişilemeyen URL'ler karantinaya alınır."),
        "results": ordered,
    }
    json.dump(out, open(OUT, "w"), ensure_ascii=False, indent=None)
    print(f"\nBitti: {time.time()-t0:.0f} sn | erişilebilir: {out['reachable']}/{out['total']} | ölü: {len(dead)}")
    for d in dead:
        print(f"  ÖLÜ: {d['id']:40s} {d['status']} {d['reason'][:70]}")
    imgs = [r for r in ordered if r["kind"] == "image"]
    print(f"\nGörsel dönen ({len(imgs)}):")
    for i in imgs: print(f"  GÖRSEL: {i['id']:36s} {i['url'][:70]}")

if __name__ == "__main__":
    main()
