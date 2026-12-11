import sys
from playwright.sync_api import sync_playwright
from pwhelp import launch

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173"

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

    for path, probes in [
        ("/quadrat", ["ECO-P-17-Q1", "ECO-P-18-Q1", "ECO-P-18-Q2", "确认记录", "样方发放单"]),
        ("/review", ["ECO-APPLY-20261211-01", "沈砚", "陆南", "顾衡", "签收原发放单", "领取北坡补验"]),
        ("/outteam", ["南坡领队签名", "陆南", "ECO-APPLY-20261211-01"]),
        ("/", ["生态监测台", "植被样方", "样方发放复查入口"]),
        ("/plot", ["ECO-P-17", "ECO-P-18", "北岭植被监测样地", "撤回记录"]),
    ]:
        print(f"=== {path} ===")
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(400)
        body = page.inner_text("body")
        for probe in probes:
            print(f"  {'OK ' if probe in body else 'MISS'} {probe}")
    print("\n--- console/page errors ---")
    for e in errors:
        print(e)
    browser.close()
