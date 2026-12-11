from playwright.sync_api import sync_playwright
from pwhelp import launch

BASE = "http://127.0.0.1:4173"
PATHS = ["/", "/plot", "/quadrat", "/quadrat.html", "/review.html", "/outteam.html", "/desk.html"]
with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1280, "height": 800})
    for path in PATHS:
        pg = ctx.new_page()
        errs, failed = [], []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        pg.goto(BASE + path, wait_until="networkidle")
        pg.wait_for_timeout(500)
        print(f"{path}: pageerrors={errs} failed={[f for f in failed if 'favicon' not in f]}")
        pg.close()
    b.close()
