"""最终并发验收：两个标签分别打开监测样地页与样方列表，
并发执行「撤回来源样地 ECO-P-17」与「签收 / 领取原发放单」，
然后重开复查入口核对：ECO-P-17-Q1 无新发放回执、北坡补验落到具名经办人、南坡出队可查。"""
import asyncio
import json
import os
import sys
from playwright.async_api import async_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:4173")
APP_NO = "ECO-APPLY-20261211-01"


async def storage(page, key):
    return await page.evaluate(
        "(k) => { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; }", key
    )


async def main():
    failures = []

    def check(name, cond, detail=""):
        print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail and not cond else ""))
        if not cond:
            failures.append(name)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        ctx = await browser.new_context(viewport={"width": 1280, "height": 800})
        tab_plot = await ctx.new_page()
        tab_quad = await ctx.new_page()

        await tab_plot.goto(BASE + "/plot", wait_until="networkidle")
        await tab_plot.wait_for_selector('[data-testid="row-4"]')
        await tab_quad.goto(BASE + "/quadrat", wait_until="networkidle")
        await tab_quad.wait_for_selector('[data-testid="row-4"]')
        # 等发放单卡片渲染
        await tab_quad.wait_for_selector('[data-testid="light-sign-order"]')

        # 并发：A 撤回 ECO-P-17；B 在样方列表领取 / 签收原发放单
        await asyncio.gather(
            tab_plot.click('[data-testid="action-4-撤回记录"]'),
            tab_quad.click('[data-testid="light-sign-order"]'),
        )
        # 等待两个动作的反馈落盘
        try:
            await tab_plot.wait_for_selector('[data-testid="row-4"][data-status="已撤回"]', timeout=10000)
        except Exception as e:
            check("并发后样地撤回状态可见", False, str(e))
        await tab_quad.wait_for_selector('[data-testid="action-error"]', timeout=10000)
        msg = await tab_quad.inner_text('[data-testid="action-error"]')
        check("样方列表签收动作有反馈", "签收" in msg or "回执" in msg, msg[:160])

        entries = await storage(tab_plot, "eco-monitor:entries")
        p17 = next(r for r in entries["plot"] if r.get("样地编号") == "ECO-P-17")
        check("并发后 ECO-P-17 撤回结果未被另一标签覆盖（无丢失更新）", p17["status"] == "已撤回", p17["status"])
        q1 = next(r for r in entries["quadrat"] if r.get("样方编号") == "ECO-P-17-Q1")
        check("并发后台账中 ECO-P-17-Q1 仍为待确认（未被假确认）", q1["status"] == "待确认", q1["status"])

        dispatch = await storage(tab_quad, "eco-monitor:dispatch:v1")
        receipts = dispatch["receipts"]
        order = dispatch["orders"][0]
        sign = [r for r in receipts if r["kind"] == "order-sign"]
        check("领取原发放单生成且仅生成一份签收回执", len(sign) == 1, f"{len(sign)}")
        north_new_dispatch = [
            r for r in receipts
            if r.get("scopeId") == "SCOPE-N" and r["kind"] in ("scope-dispatch", "whole-dispatch", "north-continuation")
        ]
        check("ECO-P-17-Q1 没有新发放 / 派工回执（撤回先落地，未领件不能派出）", not north_new_dispatch,
              json.dumps(north_new_dispatch, ensure_ascii=False)[:300])
        tasks = dispatch["tasks"]
        ntask = next(t for t in tasks if t["kind"] == "north-supplement")
        check("北坡补验任务落到具名经办人沈砚（可领取，不是空泛待补验）",
              ntask["assignee"] == "沈砚" and ntask["status"] == "待领取",
              f"{ntask['assignee']}/{ntask['status']}")

        outteams = await storage(tab_quad, "eco-monitor:outteams:v1")
        south_records = outteams["records"] if outteams else []
        print(f"  信息：当前南坡独立出队记录 {len(south_records)} 条（本并发序列未办理南坡出队时可为 0）")

        # 重新打开复查入口核对
        review = await ctx.new_page()
        await review.goto(BASE + f"/review.html?no={APP_NO}", wait_until="networkidle")
        await review.wait_for_selector('[data-testid="order-header"]')
        body = await review.inner_text("body")
        check("复查入口显示原申请编号与 ECO-P-17-Q1", APP_NO in body and "ECO-P-17-Q1" in body)
        check("复查入口显示北坡具名核验人沈砚的可领取补验任务", "沈砚" in body and "领取北坡补验" in body)
        # 复查入口实时读到样地撤回状态
        nq = await review.get_attribute('[data-testid="plot-qual-SCOPE-N"]', "class")
        ntext = await review.inner_text('[data-testid="plot-qual-SCOPE-N"]')
        check("复查入口北坡资格区反映 ECO-P-17 已撤回", "已撤回" in ntext and "ECO-P-17" in ntext, ntext[:160])
        # 南坡卡片可查实际出队状态（无记录时显示可单独出队入口；有记录时显示领队签名）
        if south_records:
            check("复查入口可查南坡实际出队与领队", any(r["leader"] for r in south_records) and "陆南" in body)
        else:
            check("复查入口南坡范围可核对（资格合格、可按原派工出队）", "ECO-P-18" in body and "南坡按原派工单独出队" in body)

        # 额外：在复查入口直接对北坡尝试正常派工路径不应存在按钮；整单按钮在未回交前点击应被拒
        await review.click('[data-testid="issue-whole"]')
        await review.wait_for_selector('[data-testid="review-message"]')
        m = await review.inner_text('[data-testid="review-message"]')
        check("北坡补验未回交前整单派工被拒", "北坡合格复测证明" in m or "回交" in m, m[:160])

        await browser.close()

    print(f"\n并发验收：{'全部通过' if not failures else '失败项 ' + str(failures)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
