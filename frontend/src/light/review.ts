/**
 * 样方发放单 · 复查交付入口（轻量多页台）。
 * 覆盖：签收找回、按原申请编号实领北坡补验、回交证明、南坡独立出队对账、
 * 北坡续办 / 整单一次派工 / 批准人补证办结两条路径、回执与原样地版本核对。
 */
import './light.css'
import * as engine from '../eco/engine'
import { ECO } from '../eco/seed-eco'
import type { OrderDetail } from '../eco/engine'
import type { EcoTask, Proof, Receipt } from '../eco/types'

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function badge(text: string, cls: 'gray' | 'blue' | 'green' | 'red' | 'amber' = 'gray'): string {
  return `<span class="badge ${cls}">${esc(text)}</span>`
}

const KIND_LABEL: Record<Receipt['kind'], string> = {
  'order-sign': '签收',
  'scope-dispatch': '南坡单独出队',
  'whole-dispatch': '整单整体派工',
  'north-continuation': '北坡补验续办',
  'outteam-reconcile': '出队回执对账',
  'proof-collect': '原出队证明收取',
  'order-close': '全单办结',
}

let currentNo = new URLSearchParams(window.location.search).get('no') || ''
let detail: OrderDetail | null = null
let notice: { kind: 'error' | 'success' | 'info'; text: string } | null = null

function $(selector: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) throw new Error(`缺少节点 ${selector}`)
  return el
}

function renderNotice(): void {
  $('#message-slot').innerHTML = notice
    ? `<div class="alert ${notice.kind === 'error' ? 'error' : notice.kind === 'success' ? 'success' : 'info'}" role="alert" data-testid="review-message">${esc(notice.text)}</div>`
    : ''
}

function renderOrderList(): void {
  const orders = engine.listOrders()
  $('#order-list').innerHTML = orders
    .map(
      (o) =>
        `<button type="button" class="btn small" data-open-no="${esc(o.applicationNo)}" data-testid="order-item-${esc(o.id)}" style="margin:0 6px 6px 0">
          <span class="mono">${esc(o.applicationNo)}</span> · ${esc(o.status)}
        </button>`,
    )
    .join('')
}

function receiptCard(r: Receipt): string {
  return `<div class="receipt-item" data-testid="receipt-${esc(r.id)}">
    <div class="r-title">${badge(KIND_LABEL[r.kind], r.kind === 'whole-dispatch' || r.kind === 'order-close' ? 'green' : 'blue')} ${esc(r.title)}</div>
    <div class="r-meta">回执号 <span class="mono">${esc(r.id)}</span> · 经办人 ${esc(r.actor)} · ${esc(engine.formatAt(r.at))} · 来源 ${esc(r.source)}</div>
    ${r.plotCode ? `<div class="r-meta">核对原样地：<span class="mono">${esc(r.plotCode)}</span>（${esc(r.plotName || '')} / 版本 ${esc(r.plotVersion || '—')}）· 原样方号 <span class="mono">${esc(r.quadratNo || '—')}</span></div>` : ''}
    ${r.detail ? `<div class="r-meta">${esc(r.detail)}</div>` : ''}
  </div>`
}

function proofCard(p: Proof, testid: string): string {
  const cls = p.result === '合格' || p.result === '已收取' ? 'green' : 'red'
  return `<div class="receipt-item" data-testid="${testid}">
    <div class="r-title">${badge(p.result, cls)} 回交证明 <span class="mono">${esc(p.id)}</span></div>
    <dl class="kv" style="margin-bottom:0">
      <dt>原样方号</dt><dd class="mono" data-testid="${testid}-quadrat">${esc(p.originalQuadratNo)}</dd>
      <dt>实际核验人</dt><dd data-testid="${testid}-verifier">${esc(p.actualVerifier)}</dd>
      <dt>证明编号</dt><dd class="mono">${esc(p.evidenceNo || '—')}</dd>
      <dt>回交时间</dt><dd>${esc(engine.formatAt(p.submittedAt))}</dd>
      <dt>说明</dt><dd>${esc(p.summary)}</dd>
    </dl>
  </div>`
}

function taskCard(t: EcoTask): string {
  const statusCls = t.status === '待领取' ? 'amber' : t.status === '已领取' ? 'blue' : 'green'
  const claimButton =
    t.status === '待领取'
      ? `<button type="button" class="btn primary small" data-eco-act="claim-${t.kind}" data-task-id="${esc(t.id)}" data-testid="${t.kind === 'north-supplement' ? 'claim-north-task' : 'claim-approver-task'}">
           ${t.kind === 'north-supplement' ? `按原申请编号领取北坡补验（具名核验人 ${esc(t.assignee)}）` : `原批准人领取补证任务（${esc(t.assignee)}）`}
         </button>`
      : `<span class="muted">经办人：<strong>${esc(t.claimedBy || t.assignee)}</strong> · ${esc(engine.formatAt(t.claimedAt || t.createdAt))}</span>`
  return `<div class="receipt-item" data-testid="task-${esc(t.id)}">
    <div class="r-title">${badge(t.status, statusCls)} ${esc(t.title)}</div>
    <div class="r-meta">任务号 <span class="mono">${esc(t.id)}</span> · 具名经办人 <strong data-testid="task-assignee">${esc(t.assignee)}</strong></div>
    ${t.detail ? `<div class="r-meta">${esc(t.detail)}</div>` : ''}
    <div style="margin-top:8px">${claimButton}</div>
  </div>`
}

function scopeCard(d: OrderDetail, scopeId: 'SCOPE-N' | 'SCOPE-S'): string {
  const isN = scopeId === 'SCOPE-N'
  const scope = d.order.scopes.find((s) => s.scopeId === scopeId)!
  const check = isN ? d.northCheck : d.southCheck
  const tasks = d.tasks.filter((t) => t.scopeId === scopeId)
  const proofs = d.proofs.filter((p) => p.scopeId === scopeId)
  const receipts = d.receipts.filter((r) => r.scopeId === scopeId)
  const outTeams = d.outTeams.filter((o) => o.scopeId === scopeId)
  const stateCls = scope.state.includes('撤回') ? 'red' : scope.state.includes('完成') || scope.state.includes('办结') || scope.state.includes('出队') || scope.state.includes('派工') ? 'green' : scope.state.includes('回交') || scope.state.includes('领取') ? 'blue' : 'amber'

  let actions = ''
  if (isN) {
    const northTask = tasks.find((t) => t.kind === 'north-supplement')
    const northProof = proofs.find((p) => p.kind === 'north-retest')
    actions += `<h3>北坡补验任务（发放时派给具名核验人）</h3>`
    actions += northTask ? taskCard(northTask) : `<div class="alert error">缺少可领取的北坡补验任务——只有「待补验」状态不算办理。</div>`
    if (northTask && northTask.status !== '待领取' && !northProof) {
      actions += `<form data-eco-form="north-proof" class="card" style="background:#fbfdfb;margin:8px 0;padding:12px">
        <div class="form-grid">
          <div class="field"><label>实际核验人（须落到具名经办人）</label><input id="np-verifier" data-testid="np-verifier" value="${esc(northTask.claimedBy || northTask.assignee)}" /></div>
          <div class="field"><label>复测结论</label>
            <select id="np-result" data-testid="np-result"><option value="合格">合格复测证明</option><option value="不合格">不合格</option></select>
          </div>
          <div class="field"><label>证明编号（可留空自动生成）</label><input id="np-evidence" data-testid="np-evidence" placeholder="NC-xxxx" /></div>
          <div class="field" style="grid-column:1/-1"><label>复测说明（回交证明须载明原样方号 ${esc(scope.quadratNo)}）</label><textarea id="np-summary" data-testid="np-summary" placeholder="北坡缺段复测过程与结论…">北坡 ${esc(scope.quadratNo)} 缺段补验完成，样方编号、位置与原登记一致，复测合格。</textarea></div>
        </div>
        <div class="row" style="margin-top:10px;justify-content:flex-end">
          <button class="btn primary" type="submit" data-testid="submit-north-proof">回交证明（载明原样方号与实际核验人）</button>
        </div>
      </form>`
    }
    if (northProof) actions += proofCard(northProof, 'north-proof-card')
    if (northProof?.result === '合格' && !scope.continuationReceiptId && !d.order.wholeDispatchReceiptId) {
      actions += `<div class="row" style="margin-top:8px"><button class="btn primary" type="button" data-eco-act="continue-north" data-testid="continue-north">核验人续办北坡（回交后只续办北坡，南坡作历史）</button></div>`
    }
    if (scope.continuationReceiptId) {
      const r = d.receipts.find((x) => x.id === scope.continuationReceiptId)
      if (r) actions += receiptCard(r)
    }
  } else {
    actions += `<h3>南坡实际出队与回执</h3>`
    if (outTeams.length) {
      actions += outTeams
        .map(
          (o) => `<div class="receipt-item" data-testid="outteam-${esc(o.id)}">
          <div class="r-title">${badge(o.status, o.status === '已纳入发放回执' ? 'green' : 'amber')} 独立出队登记 <span class="mono">${esc(o.registerNo)}</span></div>
          <div class="r-meta">南坡领队签名：<strong data-testid="south-leader">${esc(o.leader)}</strong> · ${esc(engine.formatAt(o.signedAt))} · 原样方 <span class="mono">${esc(o.quadratNo)}</span>（${esc(o.plotCode)} ${esc(o.plotVersion)}）</div>
        </div>`,
        )
        .join('')
      const unreconciled = outTeams.some((o) => !o.reconciledReceiptId)
      if (unreconciled) {
        actions += `<div class="alert info">南坡领队已在独立出队登记签名，发放页尚未纳入该回执；可对账找回那一份南坡回执。</div>
          <button class="btn" type="button" data-eco-act="reconcile-south" data-testid="reconcile-south">对账纳入南坡出队回执</button>`
      }
    } else {
      actions += `<p class="muted">尚无独立出队登记；南坡可在签收后按原派工单独出队，或等北坡补验后随原整单一起出队。</p>`
    }
    if (!scope.outTeamId && !scope.dispatchReceiptId) {
      actions += `<div class="row" style="margin-top:8px"><button class="btn primary" type="button" data-eco-act="dispatch-south" data-testid="dispatch-south">南坡按原派工单独出队</button>
        <a class="btn" href="/outteam.html?no=${encodeURIComponent(d.order.applicationNo)}" data-testid="goto-outteam-page">去独立出队登记页由领队签名</a></div>`
    } else {
      actions += `<div class="alert success">南坡 ${esc(scope.plotCode)} 已实际出队，系统不会再派第二次。</div>`
    }
    receipts.forEach((r) => actions += receiptCard(r))
  }

  const qual = check?.qualification
  return `<div class="scope-card ${isN ? 'north' : 'south'}" data-testid="scope-${scopeId}">
    <div class="row" style="justify-content:space-between">
      <h2 style="margin:0">${esc(scope.segment)}范围 · ${esc(scope.plotName)}</h2>
      ${badge(scope.state, stateCls)}
    </div>
    <dl class="kv">
      <dt>真实样地编号</dt><dd class="mono" data-testid="plot-code-${scopeId}">${esc(scope.plotCode)}</dd>
      <dt>同名地块</dt><dd>${esc(scope.plotName)}（另有 ${isN ? '南坡 ECO-P-18' : '北坡 ECO-P-17'} 同名，登记号不同，不替代）</dd>
      <dt>使用版本</dt><dd class="mono" data-testid="plot-version-${scopeId}">${esc(scope.plotVersion)}</dd>
      <dt>原样方号</dt><dd class="mono">${esc(scope.quadratNo)}</dd>
      <dt>申请授权</dt><dd>${scope.authorizedAtApplication ? '受理时已授权' : '未授权'}；领用人已同意缺段补验</dd>
    </dl>
    ${qual ? `<div class="alert ${qual.eligible ? 'success' : 'error'}" data-testid="plot-qual-${scopeId}">${esc(qual.message)}</div>` : ''}
    ${actions}
  </div>`
}

function renderDetail(): void {
  const slot = $('#detail-slot')
  if (!detail) {
    slot.innerHTML = `<div class="card"><h2>复查交付入口</h2><p class="muted">输入原申请编号或发放单号打开原号；首次进入默认打开当前唯一一笔样方发放单。</p></div>`
    return
  }
  const o = detail.order
  const signReceipt = detail.receipts.find((r) => r.kind === 'order-sign')
  const wholeReceipt = detail.receipts.find((r) => r.kind === 'whole-dispatch')
  const closeReceipt = detail.receipts.find((r) => r.kind === 'order-close')
  const collectTask = detail.tasks.find((t) => t.kind === 'collect-outproof')
  const collectedProof = detail.proofs.find((p) => p.kind === 'south-outproof')
  const northProof = detail.proofs.find((p) => p.kind === 'north-retest')

  let approverBlock = ''
  if (detail.outTeams.length > 0 || collectTask) {
    approverBlock = `<div class="card" data-testid="approver-block">
      <h2>原批准人补证（南坡先出队情形）</h2>
      <p class="muted">南坡领队已在独立出队登记签名时，原批准人必须有<strong>可领取的补证任务</strong>，实际收取原出队证明后才能办全单；只有「待补验」字样不算办理。</p>
      ${collectTask ? taskCard(collectTask) : '<div class="alert info">正在为原批准人 ' + esc(o.approver) + ' 建立可领取的补证任务…</div>'}
      ${collectTask && collectTask.status !== '待领取' && !collectedProof ? `
        <form data-eco-form="collect-proof" class="card" style="background:#fbfdfb;margin:8px 0;padding:12px">
          <div class="form-grid">
            <div class="field"><label>原出队证明编号 *</label><input id="cp-evidence" data-testid="cp-evidence" placeholder="CD-PROOF-xxxx" required /></div>
            <div class="field"><label>证明来源领队</label><input id="cp-from" data-testid="cp-from" value="${esc(detail.outTeams[0]?.leader || ECO.southLeader)}" /></div>
            <div class="field" style="grid-column:1/-1"><label>收取说明</label><textarea id="cp-note" data-testid="cp-note">已向南坡领队实际收取原出队证明并核对登记编号与签名。</textarea></div>
          </div>
          <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn primary" type="submit" data-testid="collect-out-proof">登记已收取原出队证明</button></div>
        </form>` : ''}
      ${collectedProof ? proofCard(collectedProof, 'south-proof-card') : ''}
      ${collectTask?.status === '已完成' && !closeReceipt ? `<div class="row" style="margin-top:8px"><button class="btn primary" type="button" data-eco-act="close-full" data-testid="close-full-order">办理全单（凭补证办结，不重复派南坡）</button></div>` : ''}
      ${closeReceipt ? receiptCard(closeReceipt) : ''}
    </div>`
  }

  const wholeBlock = `<div class="card" data-testid="whole-block">
    <h2>原整单派工（北坡补验后一起出队路径）</h2>
    <p class="muted">复查组签收后，南坡可单独出队；也可等北坡具名核验人回交合格证明后，对原整单签<strong>一次</strong>整体派工。已出队的南坡不会再被派第二次。</p>
    ${wholeReceipt ? receiptCard(wholeReceipt) : `
      <div class="row">
        <button class="btn primary" type="button" data-eco-act="issue-whole" data-testid="issue-whole">北坡补验合格后 · 给原单签一次整体派工</button>
        <span class="muted">前提：已签收${signReceipt ? '（已满足）' : '（尚未签收）'}；北坡合格证明${northProof?.result === '合格' ? '（已回交）' : '（未回交）'}</span>
      </div>`}
  </div>`

  slot.innerHTML = `
    <div class="card" data-testid="order-header">
      <div class="row" style="justify-content:space-between;align-items:flex-start">
        <div>
          <h2 style="margin-bottom:4px">${esc(o.title)}</h2>
          <div class="muted">发放单号 <span class="mono" data-testid="order-id">${esc(o.id)}</span> ｜ 原申请编号 <span class="mono" data-testid="application-no">${esc(o.applicationNo)}</span></div>
        </div>
        ${badge(o.status, o.status === '已办结' || o.status === '整单已签发' ? 'green' : 'blue')}
      </div>
      <dl class="kv" style="grid-template-columns:110px 1fr 110px 1fr">
        <dt>原批准人</dt><dd>${esc(o.approver)}</dd>
        <dt>领用人</dt><dd>${esc(o.recipient)}（已同意缺段补验）</dd>
        <dt>复查组</dt><dd>${esc(o.reviewTeam)}</dd>
        <dt>申请受理</dt><dd>${esc(o.applicant)}</dd>
      </dl>
      <div class="alert info">原申请受理时北坡、南坡两个区段都有授权；本单为同一笔发放单的两件范围。发放时已向北坡具名核验人 <strong>${ECO.northVerifier}</strong> 派发可领取的补验任务。</div>
      <div class="row">
        ${signReceipt ? receiptCard(signReceipt) : `<button class="btn primary" type="button" data-eco-act="sign" data-testid="sign-order">复查组签收原发放单（操作即时落盘）</button>`}
      </div>
    </div>

    <div class="grid2">
      ${scopeCard(detail, 'SCOPE-N')}
      ${scopeCard(detail, 'SCOPE-S')}
    </div>

    ${approverBlock}
    ${wholeBlock}

    <div class="card" data-testid="receipt-history">
      <h2>回执 · 证明 · 事件（可核对原样地编号与版本）</h2>
      <h3>全部回执（${detail.receipts.length}）</h3>
      ${detail.receipts.length ? detail.receipts.map(receiptCard).join('') : '<p class="muted">暂无回执。</p>'}
      <h3>回交证明（${detail.proofs.length}）</h3>
      ${detail.proofs.length ? detail.proofs.map((p) => proofCard(p, `proof-${p.id}`)).join('') : '<p class="muted">暂无回交证明。</p>'}
      <h3>办理时间线</h3>
      <ul class="timeline" data-testid="event-timeline">
        ${detail.events.map((e) => `<li><div class="t-at">${esc(engine.formatAt(e.at))} · ${esc(e.type)}${e.actor ? ' · ' + esc(e.actor) : ''}</div><div>${esc(e.text)}</div></li>`).join('')}
      </ul>
    </div>
  `
}

function refresh(text?: string, kind: 'error' | 'success' | 'info' = 'success'): void {
  if (text) notice = { kind, text }
  openCurrent()
}

function openCurrent(): void {
  if (!currentNo) {
    const orders = engine.listOrders()
    currentNo = orders[0]?.applicationNo || ''
  }
  if (!currentNo) {
    detail = null
    renderDetail()
    renderOrderList()
    return
  }
  detail = engine.getOrderDetail(currentNo)
  // 南坡已有独立出队登记时，确保原批准人名下存在「可领取」的补证任务（幂等）。
  if (detail && detail.outTeams.length > 0 && !detail.tasks.some((t) => t.kind === 'collect-outproof')) {
    const ensured = engine.ensureApproverProofTask(currentNo)
    if (ensured.ok) detail = engine.getOrderDetail(currentNo)
  }
  renderOrderList()
  renderDetail()
  renderNotice()
  const input = document.querySelector<HTMLInputElement>('#lookup-no')
  if (input && document.activeElement !== input) input.value = currentNo
}

function runAction(act: string, taskId?: string): void {
  if (!currentNo) return
  let result: engine.EcoResult<unknown>
  switch (act) {
    case 'sign':
      result = engine.signOrder(currentNo)
      break
    case 'claim-north-supplement':
      result = engine.claimNorthTask(currentNo)
      break
    case 'claim-collect-outproof':
      result = engine.claimApproverTask(taskId || currentNo)
      break
    case 'reconcile-south':
      result = engine.reconcileOutTeams(currentNo)
      break
    case 'dispatch-south':
      result = engine.dispatchSouthAlone(currentNo)
      break
    case 'continue-north':
      result = engine.continueNorthOnly(currentNo)
      break
    case 'issue-whole':
      result = engine.issueWholeOrder(currentNo)
      break
    case 'close-full':
      result = engine.closeFullOrderWithProof(currentNo)
      break
    default:
      return
  }
  refresh(result.message, result.ok ? 'success' : 'error')
}

/* 查找栏 */
document.addEventListener('DOMContentLoaded', () => {
  const lookup = $('#lookup-no') as HTMLInputElement
  lookup.value = currentNo
  $('#lookup-btn').addEventListener('click', () => {
    currentNo = lookup.value.trim()
    notice = null
    openCurrent()
  })
  lookup.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      currentNo = lookup.value.trim()
      notice = null
      openCurrent()
    }
  })
  $('#order-list').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-open-no]')
    if (!btn) return
    currentNo = btn.dataset.openNo || ''
    notice = null
    openCurrent()
  })
  openCurrent()
})

/* 详情区点击委托 */
document.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-eco-act]')
  if (!btn) return
  runAction(btn.dataset.ecoAct || '', btn.dataset.taskId)
})

/* 证明表单提交委托 */
document.addEventListener('submit', (event) => {
  const form = event.target as HTMLFormElement
  const kind = form.dataset.ecoForm
  if (!kind) return
  event.preventDefault()
  if (kind === 'north-proof') {
    const verifier = (document.querySelector<HTMLInputElement>('#np-verifier') as HTMLInputElement).value
    const result = (document.querySelector<HTMLSelectElement>('#np-result') as HTMLSelectElement).value as '合格' | '不合格'
    const summary = (document.querySelector<HTMLTextAreaElement>('#np-summary') as HTMLTextAreaElement).value
    const evidenceNo = (document.querySelector<HTMLInputElement>('#np-evidence') as HTMLInputElement).value
    const r = engine.submitNorthProof(currentNo, { actualVerifier: verifier, result, summary, evidenceNo })
    refresh(r.message, r.ok ? 'success' : 'error')
  } else if (kind === 'collect-proof') {
    const evidenceNo = (document.querySelector<HTMLInputElement>('#cp-evidence') as HTMLInputElement).value
    const note = (document.querySelector<HTMLTextAreaElement>('#cp-note') as HTMLTextAreaElement).value
    const collectedFrom = (document.querySelector<HTMLInputElement>('#cp-from') as HTMLInputElement).value
    const r = engine.recordCollectedOutProof(currentNo, { evidenceNo, note, collectedFrom })
    refresh(r.message, r.ok ? 'success' : 'error')
  }
})

/* 跨标签 / 窗口聚焦：另一标签签收、撤回、登记后自动对账刷新 */
window.addEventListener('storage', (event) => {
  if (event.key?.startsWith('eco-monitor:')) openCurrent()
})
window.addEventListener('focus', () => openCurrent())
