from playwright.sync_api import sync_playwright
from pwhelp import launch
with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={"width":1280,"height":800}); pg = ctx.new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("http://127.0.0.1:5173/", wait_until="networkidle")
    pg.click('a.nav-item[href="/quadrat"]')
    pg.wait_for_selector('[data-testid="vue-claim-dispatch"]')
    pg.click('[data-testid="vue-claim-dispatch"]')
    pg.wait_for_selector('[data-testid="vue-dispatch-notice"]', timeout=15000)
    print("dev Vue claim notice:", pg.inner_text('[data-testid="vue-dispatch-notice"]')[:80])
    print("pageerrors:", errs)
    b.close()
