import sys
from playwright.sync_api import sync_playwright
from pwhelp import launch, NetMeter

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/quadrat"
SELECTOR = sys.argv[2] if len(sys.argv) > 2 else "button:has-text('确认记录')"

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    meter = NetMeter(ctx, page)
    page.goto(URL, wait_until="load")
    page.locator(SELECTOR).first.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(500)
    rep = meter.report()
    print("TOTAL SCRIPT WIRE BYTES:", rep["script_bytes"], "LIMIT 40000 ->", "PASS" if rep["script_bytes"] <= 40000 else "FAIL")
    for url, n in sorted(rep["files"], key=lambda x: -x[1]):
        print(f"  {n:8d}  {url}")
    browser.close()
