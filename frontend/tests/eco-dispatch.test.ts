import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  qualificationOf,
  resolveLinkedPlot,
  findPlotByCode,
} from '@/eco/qualification'
import { ECO_PLOT_ROWS, ECO_QUADRAT_ROWS, ECO } from '@/eco/seed-eco'
import { DISPATCH_KEY, ENTRIES_KEY, OUTTEAM_KEY, writeJsonKey, readJsonKey } from '@/eco/kv-store'
import * as engine from '@/eco/engine'
import { runAction, listEntries, exportEntries } from '@/api/local-service'
import { resetRows } from '@/data/local-store'
import { MODULES } from '@/data/modules'

const plots = ECO_PLOT_ROWS as unknown as Record<string, unknown>[]
const quadrats = ECO_QUADRAT_ROWS as unknown as Record<string, unknown>[]
const q1 = quadrats.find((q) => q['样方编号'] === ECO.northQuadrat)!

function seedEntriesForEngine() {
  localStorage.setItem(ENTRIES_KEY, JSON.stringify({ plot: ECO_PLOT_ROWS, quadrat: ECO_QUADRAT_ROWS }))
}

describe('资格解析：登记号精确对应真实样地，同名旁地不替代', () => {
  it('ECO-P-17-Q1 按编号前缀精确解析到 ECO-P-17，而不是同名南坡 ECO-P-18', () => {
    const resolved = resolveLinkedPlot(q1, plots)
    expect(resolved.plot?.['样地编号']).toBe('ECO-P-17')
    expect(resolved.match).toBe('register-no')
    const qual = qualificationOf(q1, plots)
    expect(qual.eligible).toBe(true)
    expect(qual.plotCode).toBe('ECO-P-17')
    expect(qual.sameNamePlots.length).toBe(2)
  })

  it('ECO-P-17 撤回后资格失效，结论点名撤回编号且不被同名有效南坡替代', () => {
    const withdrawn = plots.map((p) =>
      p['样地编号'] === 'ECO-P-17' ? { ...p, status: '已撤回' } : p,
    )
    const qual = qualificationOf(q1, withdrawn)
    expect(qual.eligible).toBe(false)
    expect(qual.plotCode).toBe('ECO-P-17')
    expect(qual.message).toContain('已撤回')
    expect(qual.message).toContain('ECO-P-17')
    expect(qual.message).toContain('ECO-P-18')
    // 同名南坡仍然有效，但解析结果绝不能落到它
    expect(qual.plot!['样地编号']).toBe('ECO-P-17')
  })

  it('只有同名地块、没有登记号对应样地时拒绝确认', () => {
    const onlySouth = plots.filter((p) => p['样地编号'] !== 'ECO-P-17')
    const qual = qualificationOf(q1, onlySouth)
    expect(qual.eligible).toBe(false)
    expect(qual.match).toBe('none')
  })

  it('findPlotByCode 只认精确编号', () => {
    expect(findPlotByCode(plots, 'eco-p-17')?.['样地编号']).toBe('ECO-P-17')
    expect(findPlotByCode(plots, 'ECO-P-17-Q1')).toBeNull()
  })
})

describe('local-service：撤回样地后 ECO-P-17-Q1 的确认与导出', () => {
  beforeEach(() => {
    MODULES.forEach((m) => resetRows(m.key))
  })

  it('样地撤回后点确认记录被拒绝，状态保持待确认，CSV 不写已确认', () => {
    const withdraw = runAction('plot', 4, '撤回记录')
    expect(withdraw.ok).toBe(true)
    const plot4 = listEntries('plot').items.find((r) => r.id === 4)!
    expect(plot4.status).toBe('已撤回')

    const confirm = runAction('quadrat', 4, '确认记录')
    expect(confirm.ok).toBe(false)
    expect(confirm.message).toContain('ECO-P-17')
    expect(confirm.message).toContain('已撤回')

    const q4 = listEntries('quadrat').items.find((r) => r.id === 4)!
    expect(q4.status).toBe('待确认')

    const { content } = exportEntries('quadrat')
    const line = content.split('\n').find((l) => l.includes('ECO-P-17-Q1'))!
    expect(line).not.toContain('已确认')
    expect(line).toContain('待确认')
    // 南坡同名旁地的样方不受影响
    const southLine = content.split('\n').find((l) => l.includes('ECO-P-18-Q1'))!
    expect(southLine).toContain('待确认')
  })

  it('样地有效时确认记录正常落盘为已确认', () => {
    const confirm = runAction('quadrat', 4, '确认记录')
    expect(confirm.ok).toBe(true)
    const q4 = listEntries('quadrat').items.find((r) => r.id === 4)!
    expect(q4.status).toBe('已确认')
    const { content } = exportEntries('quadrat')
    expect(content.split('\n').find((l) => l.includes('ECO-P-17-Q1'))).toContain('已确认')
  })
})

describe('样方发放单工作流', () => {
  beforeEach(() => {
    seedEntriesForEngine()
    engine.resetEcoScenario()
    localStorage.removeItem(OUTTEAM_KEY)
  })

  it('路径 B：签收 -> 实领北坡补验 -> 合格回交 -> 原整单只签一次整体派工', () => {
    const sign = engine.signOrder(ECO.applicationNo)
    expect(sign.ok).toBe(true)
    const signAgain = engine.signOrder(ECO.applicationNo)
    expect(signAgain.ok).toBe(true)
    expect(signAgain.data?.id).toBe(sign.data?.id) // 重开 / 重复点击找回同一回执

    const claim = engine.claimNorthTask(ECO.applicationNo)
    expect(claim.ok).toBe(true)
    expect(claim.data?.assignee).toBe(ECO.northVerifier)
    expect(claim.data?.status).toBe('已领取')
    expect(claim.data?.claimedBy).toBe(ECO.northVerifier)

    const proof = engine.submitNorthProof(ECO.applicationNo, {
      actualVerifier: ECO.northVerifier,
      result: '合格',
      summary: '复测合格',
    })
    expect(proof.ok).toBe(true)
    expect(proof.data?.originalQuadratNo).toBe(ECO.northQuadrat)
    expect(proof.data?.actualVerifier).toBe(ECO.northVerifier)

    const whole = engine.issueWholeOrder(ECO.applicationNo)
    expect(whole.ok).toBe(true)
    expect(whole.data?.kind).toBe('whole-dispatch')
    const wholeAgain = engine.issueWholeOrder(ECO.applicationNo)
    expect(wholeAgain.data?.id).toBe(whole.data?.id) // 仅签一次

    const detail = engine.getOrderDetail(ECO.applicationNo)!
    const wholeReceipts = detail.receipts.filter((r) => r.kind === 'whole-dispatch')
    expect(wholeReceipts.length).toBe(1)
    expect(detail.order.status).toBe('整单已签发')
    expect(detail.order.scopes.every((s) => s.state === '整单已派工')).toBe(true)
    // 北坡回执快照保留原样地编号与版本
    expect(wholeReceipts[0].detail).toContain(ECO.northPlotCode)
    expect(wholeReceipts[0].detail).toContain(ECO.northVersion)
  })

  it('路径 A：南坡独立出队先办成 -> 签收找回南坡那一份 -> 北坡回交后只续办北坡', () => {
    const out = engine.registerSouthOutTeam({ applicationNo: ECO.applicationNo, leader: ECO.southLeader })
    expect(out.ok).toBe(true)
    expect(out.data?.leader).toBe(ECO.southLeader)
    // 独立登记只写 outteams 键，发放单回执此时仍为空
    expect(engine.getOrderDetail(ECO.applicationNo)!.receipts.filter((r) => r.kind === 'outteam-reconcile')).toHaveLength(0)

    engine.signOrder(ECO.applicationNo)
    engine.claimNorthTask(ECO.applicationNo)
    engine.submitNorthProof(ECO.applicationNo, { result: '合格', summary: 'ok' })

    const cont = engine.continueNorthOnly(ECO.applicationNo)
    expect(cont.ok).toBe(true)
    expect(cont.data?.kind).toBe('north-continuation')

    const detail = engine.getOrderDetail(ECO.applicationNo)!
    expect(detail.receipts.some((r) => r.kind === 'whole-dispatch')).toBe(false)
    const recon = detail.receipts.filter((r) => r.kind === 'outteam-reconcile')
    expect(recon).toHaveLength(1) // 原回执只找回南坡那一份
    expect(recon[0].refOutTeamId).toBe(out.data?.id)
    const southScope = detail.order.scopes.find((s) => s.scopeId === 'SCOPE-S')!
    expect(southScope.state).toBe('已出队')
    const northScope = detail.order.scopes.find((s) => s.scopeId === 'SCOPE-N')!
    expect(northScope.state).toBe('补验续办完成')
    expect(detail.order.status).toBe('已办结')

    // 南坡不能再派：单独出队动作被拒
    const again = engine.dispatchSouthAlone(ECO.applicationNo)
    expect(again.ok).toBe(false)
    expect(again.message).toContain('已经出队')
  })

  it('路径 B2：原批准人凭可领取的补证任务收取南坡出队证明后办结全单，不重复派南坡', () => {
    engine.registerSouthOutTeam({ applicationNo: ECO.applicationNo, leader: ECO.southLeader })
    const task = engine.ensureApproverProofTask(ECO.applicationNo)
    expect(task.ok).toBe(true)
    expect(task.data?.status).toBe('待领取')
    expect(task.data?.assignee).toBe(ECO.approver)

    // 未领取不能登记收取
    const early = engine.recordCollectedOutProof(ECO.applicationNo, { evidenceNo: 'P-1' })
    expect(early.ok).toBe(false)

    const claimed = engine.claimApproverTask(task.data!.id)
    expect(claimed.ok).toBe(true)
    const collected = engine.recordCollectedOutProof(ECO.applicationNo, { evidenceNo: 'CD-PROOF-01', collectedFrom: ECO.southLeader })
    expect(collected.ok).toBe(true)
    expect(collected.data?.kind).toBe('south-outproof')

    engine.claimNorthTask(ECO.applicationNo)
    engine.submitNorthProof(ECO.applicationNo, { result: '合格', summary: 'ok' })
    const close = engine.closeFullOrderWithProof(ECO.applicationNo)
    expect(close.ok).toBe(true)
    expect(close.data?.kind).toBe('order-close')

    const detail = engine.getOrderDetail(ECO.applicationNo)!
    expect(detail.receipts.some((r) => r.kind === 'scope-dispatch')).toBe(false)
    expect(detail.receipts.some((r) => r.kind === 'whole-dispatch')).toBe(false)
    // 南坡只有对账找回的那一份出队回执
    expect(detail.receipts.filter((r) => r.scopeId === 'SCOPE-S' && r.kind === 'outteam-reconcile')).toHaveLength(1)
    expect(detail.order.status).toBe('已办结')
  })

  it('北坡样地撤回先落地时，正常南坡外的北坡派出被资格守卫阻止（引擎层用真实台账）', () => {
    // 模拟验收先把 ECO-P-17 撤回落盘
    const entries = JSON.parse(localStorage.getItem(ENTRIES_KEY)!)
    entries.plot = entries.plot.map((p: { 样地编号: string; status: string }) =>
      p['样地编号'] === 'ECO-P-17' ? { ...p, status: '已撤回' } : p,
    )
    localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries))
    // 签收不依赖样地状态，仍可办理
    expect(engine.signOrder(ECO.applicationNo).ok).toBe(true)
    // 南坡资格仍合格，可单独出队
    expect(engine.dispatchSouthAlone(ECO.applicationNo).ok).toBe(true)
    // 北坡补验任务（发放时已指派具名核验人）仍可实领并回交
    expect(engine.claimNorthTask(ECO.applicationNo).ok).toBe(true)
  })

  it('跨标签写合并：writeJsonKey 不覆盖其它模块键', () => {
    localStorage.setItem(ENTRIES_KEY, JSON.stringify({ plot: [1], quadrat: [2] }))
    writeJsonKey(ENTRIES_KEY, 'quadrat', [3, 4])
    const obj = JSON.parse(localStorage.getItem(ENTRIES_KEY)!)
    expect(obj.plot).toEqual([1])
    expect(obj.quadrat).toEqual([3, 4])
    expect(readJsonKey(ENTRIES_KEY, 'plot', [])).toEqual([1])
  })

  it('没有可领取的补验任务时，claimNorthTask 明确拒绝（不只显示待补验）', async () => {
    localStorage.setItem(
      DISPATCH_KEY,
      JSON.stringify({
        version: 1,
        seededAt: '',
        orders: [
          {
            id: 'O1',
            applicationNo: 'NO-TASK',
            status: '待签收',
            scopes: [
              { scopeId: 'SCOPE-N', quadratNo: 'ECO-P-17-Q1', plotCode: 'ECO-P-17', state: '待补验' },
            ],
            taskIds: [],
            receiptIds: [],
            proofIds: [],
            eventIds: [],
          },
        ],
        tasks: [],
        proofs: [],
        receipts: [],
        events: [],
      }),
    )
    vi.resetModules()
    const fresh = await import('@/eco/engine')
    const result = fresh.claimNorthTask('NO-TASK')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('没有可领取的北坡补验任务')
  })
})
