import json, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/quadrat"
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width":1280,"height":800})
    page = ctx.new_page()
    client = ctx.new_cdp_session(page)
    client.send("Network.enable")
    scripts = {}
    done = {"v": False}
    client.on("Network.loadingFinished", lambda p: scripts.__setitem__(p["requestId"], p.get("encodedDataLength", 0)))
    t0 = __import__("time").time()
    page.goto(URL, wait_until="domcontentloaded")
    # wait until a 确认记录 button is usable
    btn = page.get_by_role("button", name="确认记录").first
    btn.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    # map request ids to urls via requestWillBeSent
    urls = {}
    client.on("Network.requestWillBeSent", lambda p: urls.__setitem__(p["requestId"], p["request"]["url"]) if p["type"]=="Script" else None)
    total = sum(v for k,v in scripts.items() if k in urls and urls[k].split("?")[0].endswith(".js"))
    print(json.dumps({"elapsed_ms": int((__import__("time").time()-t0)*1000), "script_encoded_total": total,
                      "files": [(urls.get(k,"?"), v) for k,v in scripts.items() if k in urls and urls[k].split("?")[0].endswith(".js")]}, ensure_ascii=False, indent=1))
    browser.close()
