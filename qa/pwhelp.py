"""Shared Playwright helpers for the ECO-P-17 acceptance verification."""
import json
import time
from playwright.sync_api import sync_playwright

CHROMIUM = "/usr/bin/chromium"


class NetMeter:
    """Accumulates actual on-wire script bytes via CDP Network events."""

    def __init__(self, ctx, page):
        self.client = ctx.new_cdp_session(page)
        self.client.send("Network.enable")
        self.req_type = {}
        self.req_url = {}
        self.script_bytes = 0
        self.script_files = []
        self._finished = {}

        def on_req(p):
            rid = p["requestId"]
            self.req_type[rid] = p.get("type", "")
            self.req_url[rid] = p["request"]["url"]

        def on_fin(p):
            rid = p["requestId"]
            if self.req_type.get(rid) == "Script":
                length = p.get("encodedDataLength", 0) or 0
                self.script_bytes += max(length, 0)
                self.script_files.append((self.req_url.get(rid, "?"), max(length, 0)))

        self.client.on("Network.requestWillBeSent", on_req)
        self.client.on("Network.loadingFinished", on_fin)

    def report(self):
        return {"script_bytes": self.script_bytes, "files": self.script_files}


def launch(pw, headless=True):
    return pw.chromium.launch(
        executable_path=CHROMIUM,
        headless=headless,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )


def read_storage(page, key="eco-monitor:entries"):
    return page.evaluate(
        "([k]) => { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; }",
        [key],
    )


def read_all_storage(page):
    return page.evaluate(
        "() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))"
    )


def dump_console(page):
    pass
