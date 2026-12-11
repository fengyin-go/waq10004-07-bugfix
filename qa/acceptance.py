"""ECO-P-17 全流程验收（Playwright + 系统 Chromium，1280x800）。

覆盖：
1. 资格错位修复（轻量样方台 + Vue 工作台）与 CSV 下载；
2. 中断签收跨标签找回 + 路径 A（南坡先出队，北坡只续办）；
3. 路径 B（整单未签发 -> 北坡回交后整单一次派工，含中断签收）；
4. 路径 2A（南坡独立出队在先，核验人先续北坡、南坡作历史）；
5. 路径 2B（原批准人领取可领取补证任务 -> 收取证明 -> 办全单）；
6. 最终状态核对（ECO-P-17-Q1 无新发放回执、南坡出队、北坡落到具名经办人）。
"""
import csv
import io
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright
from pwhelp import launch, read_storage

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:4173")
DL_DIR = "/workspace/qa/downloads"
os.makedirs(DL_DIR, exist_ok=True)
APP_NO = "ECO-APPLY-20261211-01"
NORTH = "ECO-P-17-Q1"

results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail and not cond else ""))


def storage(page, key):
    return page.evaluate("(k) => { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; }", key)


def find_row(entries, module, code_field, code):
    return next((r for r in (entries.get(module) or []) if str(r.get(code_field)) == code), None)


def withdraw_north_plot(page):
    """在 Vue 监测样地页把 ECO-P-17 撤回落地。"""
    page.goto(BASE + "/plot", wait_until="networkidle")
    page.wait_for_selector('[data-testid="row-4"]')
    page.click('[data-testid="action-4-撤回记录"]')
    page.wait_for_selector('[data-testid="row-4"][data-status="已撤回"]', timeout=10000)
    entries = storage(page, "eco-monitor:entries")
    row = find_row(entries, "plot", "样地编号", "ECO-P-17")
    return row and row["status"] == "已撤回"


def download_csv(page, testid, filename):
    with page.expect_download(timeout=10000) as di:
        page.click(f'[data-testid="{testid}"]')
    download = di.value
    path = os.path.join(DL_DIR, filename)
    download.save_as(path)
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    return rows, path


def sign_south_outteam(ctx, leader="陆南"):
    page = ctx.new_page()
    page.goto(BASE + f"/outteam.html?no={APP_NO}", wait_until="networkidle")
    page.wait_for_selector('[data-testid="sign-outteam"]')
    page.fill('[data-testid="out-leader"]', leader)
    page.click('[data-testid="sign-outteam"]')
    page.wait_for_selector('[data-testid="outteam-message"]', timeout=10000)
    msg = page.inner_text('[data-testid="outteam-message"]')
    state = storage(page, "eco-monitor:outteams:v1")
    rec = state["records"][-1]
    page.close()
    return rec, msg


def open_review(ctx, no=APP_NO):
    page = ctx.new_page()
    page.goto(BASE + f"/review.html?no={no}", wait_until="networkidle")
    page.wait_for_selector('[data-testid="order-header"]', timeout=10000)
    return page


def claim_and_return_north(page, verifier="沈砚", result="合格"):
    page.click('[data-testid="claim-north-task"]')
    page.wait_for_selector('[data-testid="submit-north-proof"]', timeout=10000)
    page.fill('[data-testid="np-verifier"]', verifier)
    page.select_option('[data-testid="np-result"]', result)
    page.fill('[data-testid="np-summary"]', f"北坡 {NORTH} 缺段复测，样方与原登记一致，结论{result}。")
    page.click('[data-testid="submit-north-proof"]')
    page.wait_for_selector('[data-testid="north-proof-card"]', timeout=10000)


def receipts_of(page):
    state = storage(page, "eco-monitor:dispatch:v1")
    return state["receipts"], state["tasks"], state["proofs"], state["orders"][0]


def main():
    with sync_playwright() as p:
        browser = launch(p)

        # ---------------- 场景 1：资格错位修复 + CSV（轻量台 + Vue） ----------------
        print("\n===== 场景 1：撤回样地后确认 ECO-P-17-Q1 被拒，CSV 正确 =====")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        page = ctx.new_page()
        ok = withdraw_north_plot(page)
        check("Vue 样地页撤回 ECO-P-17 已落盘", ok)

        q = ctx.new_page()
        q.goto(BASE + "/quadrat", wait_until="networkidle")
        q.wait_for_selector('[data-testid="row-4"]', timeout=10000)
        q.wait_for_selector('[data-testid="qual-4"]', timeout=10000)
        qual_title = q.get_attribute('[data-testid="qual-4"]', "title") or ""
        check("轻量台 ECO-P-17-Q1 显示资格失效徽标且点名 ECO-P-17 已撤回", "已撤回" in qual_title and "ECO-P-17" in qual_title, qual_title)
        q.click('[data-testid="action-4-确认记录"]')
        q.wait_for_selector('[data-testid="action-error"]', timeout=10000)
        msg = q.inner_text('[data-testid="action-error"]')
        check("轻量台点击确认记录被拒绝并说明资格", "已撤回" in msg and "ECO-P-17" in msg, msg[:120])
        status = q.get_attribute('[data-testid="row-4"]', "data-status")
        check("轻量台拒绝后行状态仍为待确认", status == "待确认", status)

        rows_csv, path = download_csv(q, "export", "light-quadrat.csv")
        qrow = next((r for r in rows_csv if r.get("样方编号") == NORTH), None)
        check("轻量台下载 CSV 含 ECO-P-17-Q1 且状态不是已确认", qrow is not None and qrow.get("status") != "已确认", json.dumps(qrow, ensure_ascii=False)[:200] if qrow else "missing")
        check("轻量台 CSV 中 ECO-P-17-Q1 为待确认", qrow and qrow.get("status") == "待确认", qrow.get("status") if qrow else "")
        srow = next((r for r in rows_csv if r.get("样方编号") == "ECO-P-18-Q1"), None)
        check("CSV 保留同名南坡 ECO-P-18-Q1 登记", srow is not None)

        v = ctx.new_page()
        v.goto(BASE + "/", wait_until="networkidle")
        v.click('a.nav-item[href="/quadrat"]')
        v.wait_for_selector('[data-module="quadrat"] [data-testid="row-4"]', timeout=10000)
        v.click('[data-testid="action-4-确认记录"]')
        v.wait_for_selector('[data-testid="action-error"]', timeout=10000)
        vmsg = v.inner_text('[data-testid="action-error"]')
        check("Vue 工作台确认记录同样被资格守卫拒绝", "ECO-P-17" in vmsg and "已撤回" in vmsg, vmsg[:120])
        vstatus = v.get_attribute('[data-testid="row-4"]', "data-status")
        check("Vue 工作台行状态仍为待确认（不再假已确认）", vstatus == "待确认", vstatus)
        vcsv, vpath = download_csv(v, "export", "vue-quadrat.csv")
        vq = next((r for r in vcsv if r.get("样方编号") == NORTH), None)
        check("Vue 导出清单 ECO-P-17-Q1 不写已确认", vq and vq.get("status") == "待确认", vq.get("status") if vq else "")
        ctx.close()

        # ---------------- 场景 2：中断签收 + 路径 A ----------------
        print("\n===== 场景 2：签收中断跨标签找回；南坡已出队，北坡回交后只续办 =====")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        setup = ctx.new_page()
        check("撤回北坡落地", withdraw_north_plot(setup))
        rec, out_msg = sign_south_outteam(ctx)
        check("南坡领队陆南在独立出队登记签名", rec and rec["leader"] == "陆南" and rec["registerNo"], out_msg)

        rv = open_review(ctx)
        rv.wait_for_selector('[data-testid="sign-order"]')
        rv.click('[data-testid="sign-order"]')
        rv.close()  # 已受理但回执尚未在本页展示即关闭签收页

        rv2 = ctx.new_page()
        rv2.goto(BASE + f"/review.html?no={APP_NO}", wait_until="networkidle")
        rv2.wait_for_selector('[data-testid="receipt-history"]', timeout=10000)
        body2 = rv2.inner_text("body")
        check("接班员另一标签重开原号找回签收回执", "签收样方发放单" in body2 and "RCPT-SIGN" in body2)
        receipts, tasks, proofs, order = receipts_of(rv2)
        sign_rcpts = [r for r in receipts if r["kind"] == "order-sign"]
        check("签收回执仅一份（幂等找回）", len(sign_rcpts) == 1, str(len(sign_rcpts)))
        check("重开时南坡独立出队登记可见且尚未重复派工", "独立出队登记" in body2 and rv2.query_selector('[data-testid="reconcile-south"]') is not None)

        rv2.click('[data-testid="reconcile-south"]')
        rv2.wait_for_selector('[data-testid="review-message"]')
        receipts, tasks, proofs, order = receipts_of(rv2)
        recon = [r for r in receipts if r["kind"] == "outteam-reconcile"]
        check("对账后只找回南坡那一份出队回执", len(recon) == 1 and recon[0]["refOutTeamId"] == rec["id"], f"{len(recon)}")
        check("北坡此时没有任何发放/派工回执", not [r for r in receipts if r.get("scopeId") == "SCOPE-N" and r["kind"] in ("scope-dispatch", "whole-dispatch")])

        claim_and_return_north(rv2)
        receipts, tasks, proofs, order = receipts_of(rv2)
        np = next((p for p in proofs if p["kind"] == "north-retest"), None)
        check("北坡回交证明载明原样方号 ECO-P-17-Q1", np and np["originalQuadratNo"] == NORTH)
        check("北坡回交证明载明实际核验人沈砚（落到具名经办人）", np and np["actualVerifier"] == "沈砚" and tasks[0]["assignee"] == "沈砚")

        rv2.click('[data-testid="continue-north"]')
        rv2.wait_for_selector('[data-testid="review-message"]')
        time.sleep(0.3)
        receipts, tasks, proofs, order = receipts_of(rv2)
        cont = [r for r in receipts if r["kind"] == "north-continuation"]
        check("回交后只续办北坡，生成一份北坡续办回执", len(cont) == 1 and cont[0]["scopeId"] == "SCOPE-N", str(len(cont)))
        check("路径 A 不签发整单整体派工", not [r for r in receipts if r["kind"] == "whole-dispatch"])
        south_dispatch = [r for r in receipts if r["kind"] == "scope-dispatch" and r.get("scopeId") == "SCOPE-S"]
        check("已出队南坡没有被再次派工", len(south_dispatch) == 0)
        check("原单办结", order["status"] == "已办结", order["status"])
        check("续办回执保留原样地编号与版本", cont and "ECO-P-17" in (cont[0].get("plotCode") or "") and cont[0].get("plotVersion") == "V2026.09-北坡版")

        rv3 = ctx.new_page()
        rv3.goto(BASE + f"/review.html?no={APP_NO}", wait_until="networkidle")
        rv3.wait_for_selector('[data-testid="receipt-history"]')
        body3 = rv3.inner_text("body")
        check("再次重开复查入口：北坡续办与南坡历史均可核对", "北坡补验续办" in body3 and rec["registerNo"] in body3 and "V2026.09-北坡版" in body3)
        ctx.close()

        # ---------------- 场景 3：路径 B（中断签收 + 整单一次派工） ----------------
        print("\n===== 场景 3：整单未签发；北坡回交后原单签一次整体派工 =====")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        setup = ctx.new_page()
        check("撤回北坡落地(B)", withdraw_north_plot(setup))
        rv = open_review(ctx)
        rv.click('[data-testid="sign-order"]')
        rv.close()
        rv2 = ctx.new_page()
        rv2.goto(BASE + f"/review.html?no={APP_NO}", wait_until="networkidle")
        rv2.wait_for_selector('[data-testid="sign-receipt"], .receipt-item', timeout=10000)
        check("B：重开找回签收", "签收样方发放单" in rv2.inner_text("body"))
        claim_and_return_north(rv2)
        rv2.click('[data-testid="issue-whole"]')
        rv2.wait_for_selector('[data-testid="review-message"]')
        time.sleep(0.3)
        receipts, tasks, proofs, order = receipts_of(rv2)
        whole = [r for r in receipts if r["kind"] == "whole-dispatch"]
        check("B：北坡回交后只签一次整体派工", len(whole) == 1, str(len(whole)))
        check("B：整单回执同时覆盖 ECO-P-17 与 ECO-P-18 及版本", whole and "ECO-P-17" in whole[0].get("detail", "") and "ECO-P-18" in whole[0].get("detail", ""))
        check("B：两件范围均为整单已派工", all(s["state"] == "整单已派工" for s in order["scopes"]))
        check("B：没有为南坡单独再出队", not [r for r in receipts if r["kind"] == "scope-dispatch"])
        ctx.close()

        # ---------------- 场景 4：2A 南坡实际出队先发生，核验人先续北坡 ----------------
        print("\n===== 场景 4：南坡独立出队在先；核验人接北坡续办、南坡作历史 =====")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        setup = ctx.new_page()
        withdraw_north_plot(setup)
        rec2, _ = sign_south_outteam(ctx)
        rv = open_review(ctx)
        rv.wait_for_selector('[data-testid="reconcile-south"]')
        claim_and_return_north(rv)
        rv.click('[data-testid="continue-north"]')
        rv.wait_for_selector('[data-testid="review-message"]')
        time.sleep(0.3)
        receipts, tasks, proofs, order = receipts_of(rv)
        check("2A：南坡以独立出队历史存在（一份对账回执）", len([r for r in receipts if r["kind"] == "outteam-reconcile"]) == 1)
        check("2A：北坡续办完成", len([r for r in receipts if r["kind"] == "north-continuation"]) == 1)
        check("2A：两种范围都没有重复派工", not [r for r in receipts if r["kind"] in ("scope-dispatch", "whole-dispatch")])
        check("2A：原单办结", order["status"] == "已办结", order["status"])
        ctx.close()

        # ---------------- 场景 5：2B 批准人补证任务路径 ----------------
        print("\n===== 场景 5：原批准人领取可领取补证任务 -> 收取证明 -> 办全单 =====")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        setup = ctx.new_page()
        withdraw_north_plot(setup)
        rec3, _ = sign_south_outteam(ctx)
        rv = open_review(ctx)
        rv.wait_for_selector('[data-testid="claim-approver-task"]', timeout=10000)
        task_state = storage(rv, "eco-monitor:dispatch:v1")["tasks"]
        ct = next(t for t in task_state if t["kind"] == "collect-outproof")
        check("2B：原批准人名下存在可领取的补证任务（非仅待补验）", ct["status"] == "待领取" and ct["assignee"] == "顾衡", json.dumps(ct, ensure_ascii=False)[:200])
        rv.click('[data-testid="claim-approver-task"]')
        rv.wait_for_selector('[data-testid="cp-evidence"]', timeout=10000)
        rv.fill('[data-testid="cp-evidence"]', "CD-PROOF-QA-001")
        rv.click('[data-testid="collect-out-proof"]')
        rv.wait_for_selector('[data-testid="south-proof-card"]', timeout=10000)
        rv.click('[data-testid="claim-north-task"]')
        rv.wait_for_selector('[data-testid="submit-north-proof"]')
        rv.click('[data-testid="submit-north-proof"]')
        rv.wait_for_selector('[data-testid="north-proof-card"]')
        rv.click('[data-testid="close-full-order"]')
        rv.wait_for_selector('[data-testid="review-message"]')
        time.sleep(0.3)
        receipts, tasks, proofs, order = receipts_of(rv)
        check("2B：生成原出队证明收取回执", any(r["kind"] == "proof-collect" and r.get("refOutTeamId") == rec3["id"] for r in receipts))
        check("2B：全单办结回执存在", any(r["kind"] == "order-close" for r in receipts))
        check("2B：未对已出队南坡新建派工/整单回执", not [r for r in receipts if r["kind"] in ("scope-dispatch", "whole-dispatch")])
        recon = [r for r in receipts if r["kind"] == "outteam-reconcile"]
        check("2B：南坡仍只找回原独立出队那一份", len(recon) == 1 and recon[0]["refOutTeamId"] == rec3["id"])
        check("2B：原单已办结", order["status"] == "已办结", order["status"])
        ctx.close()

        browser.close()

    print("\n================ 验收汇总 ================")
    failed = [r for r in results if not r[1]]
    for name, ok, detail in results:
        if not ok:
            print(f"  FAILED: {name} :: {detail}")
    print(f"TOTAL {len(results)}  PASS {len(results) - len(failed)}  FAIL {len(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
