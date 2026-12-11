/**
 * 样方发放单 / 复查交付工作流引擎（框架无关，同步落盘）。
 *
 * 所有动作都直接读写 localStorage 仓储，写盘在动作函数内同步完成，
 * 因此「操作已受理但页面尚未渲染回执」时关闭页面，接班员在另一标签重开原号
 * 仍能找回已落盘的回执。
 */
import {
  DISPATCH_KEY,
  ENTRIES_KEY,
  OUTTEAM_KEY,
  JsonStore,
  readJsonKey,
} from './kv-store'
import { ECO, buildInitialDispatch, buildInitialOutTeams } from './seed-eco'
import { findPlotByCode, qualificationOf, type QualRow } from './qualification'
import type {
  DispatchOrder,
  DispatchState,
  EcoTask,
  OutTeamRecord,
  OutTeamState,
  Proof,
  Receipt,
  ScopeId,
} from './types'

const dispatchStore = new JsonStore<DispatchState>(DISPATCH_KEY, buildInitialDispatch)
const outTeamStore = new JsonStore<OutTeamState>(OUTTEAM_KEY, buildInitialOutTeams)

let seq = 0
function rid(prefix: string): string {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 6)}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function formatAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export interface EcoResult<T = undefined> {
  ok: boolean
  message: string
  data?: T
}

function ok<T>(message: string, data?: T): EcoResult<T> {
  return { ok: true, message, data }
}
function fail<T = undefined>(message: string): EcoResult<T> {
  return { ok: false, message }
}

export function getDispatchState(): DispatchState {
  return dispatchStore.read()
}

export function getOutTeamState(): OutTeamState {
  return outTeamStore.read()
}

export function resetEcoScenario(): void {
  dispatchStore.reset()
  outTeamStore.reset()
}

/** 编号匹配：原申请编号或发放单号，忽略大小写与空白。 */
export function normalizeNo(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '')
}

export function findOrder(state: DispatchState, no: string): DispatchOrder | null {
  const target = normalizeNo(no)
  if (!target) return null
  return (
    state.orders.find((o) => normalizeNo(o.applicationNo) === target) ||
    state.orders.find((o) => normalizeNo(o.id) === target) ||
    state.orders.find((o) => normalizeNo(o.title)?.includes(target)) ||
    null
  )
}

function entriesPlots(): QualRow[] {
  return readJsonKey<QualRow[]>(ENTRIES_KEY, 'plot', [])
}

/** 实时核对某个范围对应的真实样地资格（始终读最新落盘的样地行）。 */
export function scopeQualification(order: DispatchOrder, scopeId: ScopeId) {
  const scope = order.scopes.find((s) => s.scopeId === scopeId)
  if (!scope) return null
  const pseudoQuadrat: QualRow = {
    样方编号: scope.quadratNo,
    登记编号: scope.plotCode,
    关联样地编号: scope.plotCode,
  }
  return { scope, qualification: qualificationOf(pseudoQuadrat, entriesPlots()) }
}

function logEvent(
  state: DispatchState,
  type: string,
  text: string,
  actor?: string,
  orderId?: string,
): void {
  const event = { id: rid('EVT'), at: nowIso(), orderId, type, text, actor }
  state.events.push(event)
  const order = orderId ? state.orders.find((o) => o.id === orderId) : undefined
  order?.eventIds.push(event.id)
}

function addReceipt(state: DispatchState, receipt: Receipt): Receipt {
  state.receipts.push(receipt)
  const order = state.orders.find((o) => o.id === receipt.orderId)
  order?.receiptIds.push(receipt.id)
  return receipt
}

function findReceipt(state: DispatchState, id?: string): Receipt | undefined {
  return state.receipts.find((r) => r.id === id)
}

function recomputeStatus(order: DispatchOrder): void {
  if (order.wholeDispatchReceiptId) {
    order.status = '整单已签发'
    return
  }
  const n = order.scopes.find((s) => s.scopeId === 'SCOPE-N')!
  const s = order.scopes.find((x) => x.scopeId === 'SCOPE-S')!
  const nDone = n.state === '补验续办完成' || n.state === '已办结'
  const sOut = s.state === '已出队' || s.state === '已办结'
  if (nDone && sOut) {
    order.status = '已办结'
  } else if (n.state === '补验已回交') {
    order.status = sOut ? '北坡补验已回交' : '北坡补验已回交'
  } else if (sOut) {
    order.status = '南坡已出队待北坡补验'
  } else if (order.signReceiptId) {
    order.status = '已签收'
  } else if (order.status === '待签收') {
    order.status = '待签收'
  } else {
    order.status = '部分办理中'
  }
}

function northProof(order: DispatchOrder, state: DispatchState): Proof | undefined {
  return state.proofs
    .filter((p) => p.orderId === order.id && p.scopeId === 'SCOPE-N' && p.kind === 'north-retest')
    .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1))[0]
}

function southOutRecords(order: DispatchOrder, outState: OutTeamState): OutTeamRecord[] {
  return outState.records.filter(
    (r) => r.orderId === order.id || normalizeNo(r.applicationNo) === normalizeNo(order.applicationNo),
  )
}

/* ------------------------------------------------------------------ */
/* 1. 复查组签收原发放单（同步落盘；重复 / 重开按回执找回，不重复办理） */
/* ------------------------------------------------------------------ */

export function signOrder(no: string, actor?: string): EcoResult<Receipt> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号 / 发放单号为「${no}」的样方发放单`)
  if (order.signReceiptId) {
    const existing = findReceipt(state, order.signReceiptId)
    return ok(`原签收已受理，签收回执 ${order.signReceiptId} 已从本机记录找回`, existing)
  }
  const receipt: Receipt = {
    id: rid('RCPT-SIGN'),
    kind: 'order-sign',
    orderId: order.id,
    applicationNo: order.applicationNo,
    title: `复查组签收样方发放单 ${order.id}（原申请 ${order.applicationNo}）`,
    actor: actor?.trim() || order.reviewTeam,
    at: nowIso(),
    source: 'review-sign',
    detail: `签收范围：北坡 ${ECO.northQuadrat}（${ECO.northPlotCode} ${ECO.northVersion}）、南坡 ${ECO.southQuadrat}（${ECO.southPlotCode} ${ECO.southVersion}）`,
  }
  addReceipt(state, receipt)
  order.signReceiptId = receipt.id
  order.signedAt = receipt.at
  order.signedBy = receipt.actor
  recomputeStatus(order)
  logEvent(state, '发放单签收', `${receipt.actor} 签收原发放单，回执 ${receipt.id} 已落盘；页面关闭后可凭原号重开找回。`, receipt.actor, order.id)
  dispatchStore.write(state)
  return ok(`签收成功，回执 ${receipt.id} 已保存`, receipt)
}

/* ------------------------------------------------------------------ */
/* 2. 补验入口：按原申请编号实领北坡补验任务（必须有可领取的任务）      */
/* ------------------------------------------------------------------ */

export function claimNorthTask(no: string, claimant?: string): EcoResult<EcoTask> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const task = state.tasks.find(
    (t) => t.orderId === order.id && t.kind === 'north-supplement',
  )
  if (!task) {
    return fail('该单只有「待补验」状态，没有可领取的北坡补验任务，不算办理')
  }
  if (task.status === '待领取') {
    task.status = '已领取'
    task.claimedBy = claimant?.trim() || task.assignee
    task.claimedAt = nowIso()
    const n = order.scopes.find((s) => s.scopeId === 'SCOPE-N')!
    n.state = '补验任务已领取'
    logEvent(state, '北坡补验实领', `具名核验人 ${task.claimedBy} 按原申请编号 ${order.applicationNo} 领取补验任务 ${task.id}。`, task.claimedBy, order.id)
    dispatchStore.write(state)
    return ok(`北坡补验任务已由 ${task.claimedBy} 实领`, task)
  }
  return ok(`北坡补验任务 ${task.id} 已处于「${task.status}」，经办人为 ${task.claimedBy ?? task.assignee}`, task)
}

/* ------------------------------------------------------------------ */
/* 3. 北坡核验人回交合格复测证明（载明原样方号 + 实际核验人）          */
/* ------------------------------------------------------------------ */

export interface NorthProofInput {
  actualVerifier?: string
  result?: Proof['result']
  summary: string
  evidenceNo?: string
  submittedBy?: string
}

export function submitNorthProof(no: string, input: NorthProofInput): EcoResult<Proof> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const task = state.tasks.find((t) => t.orderId === order.id && t.kind === 'north-supplement')
  if (!task) return fail('没有北坡补验任务，无法回交证明')
  if (task.status === '待领取') return fail('请先在补验入口按原申请编号领取北坡补验任务，再回交证明')
  const n = order.scopes.find((s) => s.scopeId === 'SCOPE-N')!
  const actualVerifier = input.actualVerifier?.trim() || task.claimedBy || task.assignee
  if (!actualVerifier) return fail('回交证明必须载明实际核验人')
  const result: Proof['result'] = input.result ?? '合格'
  const proof: Proof = {
    id: rid('PRF-N'),
    kind: 'north-retest',
    orderId: order.id,
    applicationNo: order.applicationNo,
    scopeId: 'SCOPE-N',
    originalQuadratNo: n.quadratNo,
    actualVerifier,
    result,
    summary: input.summary.trim() || '北坡缺段复测完成，样方记录与原样方号一致。',
    evidenceNo: input.evidenceNo?.trim() || `NC-${Date.now().toString(36).toUpperCase()}`,
    submittedBy: input.submittedBy?.trim() || actualVerifier,
    submittedAt: nowIso(),
  }
  state.proofs.push(proof)
  order.proofIds.push(proof.id)
  task.proofId = proof.id
  task.status = '已回交'
  task.completedAt = proof.submittedAt
  n.proofId = proof.id
  n.state = '补验已回交'
  recomputeStatus(order)
  logEvent(
    state,
    '北坡补验证明回交',
    `回交证明 ${proof.id}：原样方号 ${proof.originalQuadratNo}，实际核验人 ${actualVerifier}，复测结论「${result}」，证明编号 ${proof.evidenceNo}。`,
    actualVerifier,
    order.id,
  )
  dispatchStore.write(state)
  return ok(
    result === '合格'
      ? `合格复测证明已回交：原样方 ${proof.originalQuadratNo}，实际核验人 ${actualVerifier}`
      : `证明已回交但结论为「${result}」，暂不能续办 / 整单派工`,
    proof,
  )
}

/* ------------------------------------------------------------------ */
/* 4. 南坡独立出队登记（南坡领队在独立登记页签名；只写出队台账）        */
/* ------------------------------------------------------------------ */

export interface SouthOutTeamInput {
  applicationNo: string
  leader?: string
  registerNo?: string
  teamNote?: string
  signedAt?: string
}

export function registerSouthOutTeam(input: SouthOutTeamInput): EcoResult<OutTeamRecord> {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const order = findOrder(state, input.applicationNo)
  const scopeS = order?.scopes.find((s) => s.scopeId === 'SCOPE-S')
  const applicationNo = order?.applicationNo || ECO.applicationNo
  const existing = outState.records.find(
    (r) => normalizeNo(r.applicationNo) === normalizeNo(applicationNo) && r.scopeId === 'SCOPE-S',
  )
  if (existing) {
    return ok(`南坡出队登记 ${existing.registerNo} 已存在（领队 ${existing.leader} 已签名），不重复登记`, existing)
  }
  const registerNo =
    input.registerNo?.trim() ||
    `CD-NAN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(outState.records.length + 1).padStart(2, '0')}`
  if (outState.records.some((r) => r.registerNo === registerNo)) {
    return fail(`出队登记编号 ${registerNo} 已被使用`)
  }
  const record: OutTeamRecord = {
    id: rid('OUT-S'),
    registerNo,
    orderId: order?.id || ECO.orderId,
    applicationNo,
    scopeId: 'SCOPE-S',
    segment: ECO.southRegion,
    plotCode: scopeS?.plotCode || ECO.southPlotCode,
    plotName: scopeS?.plotName || ECO.sharedPlotName,
    plotVersion: scopeS?.plotVersion || ECO.southVersion,
    quadratNo: scopeS?.quadratNo || ECO.southQuadrat,
    leader: input.leader?.trim() || ECO.southLeader,
    teamNote: input.teamNote?.trim(),
    signedAt: input.signedAt || nowIso(),
    status: '已签名出队',
  }
  outState.records.push(record)
  outTeamStore.write(outState)
  return ok(`南坡领队 ${record.leader} 已在独立出队登记 ${registerNo} 签名；发放页对账纳入前不生成发放回执`, record)
}

/** 把独立出队登记对账纳入发放单（生成唯一一份南坡回执，不重新派工）。 */
export function reconcileOutTeams(no?: string): EcoResult<Receipt[]> {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const targets = no ? state.orders.filter((o) => normalizeNo(o.applicationNo) === normalizeNo(no) || normalizeNo(o.id) === normalizeNo(no)) : state.orders
  const created: Receipt[] = []
  for (const order of targets) {
    const records = southOutRecords(order, outState)
    for (const rec of records) {
      // 只有「对账纳入」回执才算已纳入；收取证明的 proof-collect 回执也会引用出队记录，不能据此跳过对账。
      if (
        rec.reconciledReceiptId ||
        state.receipts.some((r) => r.kind === 'outteam-reconcile' && r.refOutTeamId === rec.id)
      ) {
        continue
      }
      const scope = order.scopes.find((s) => s.scopeId === 'SCOPE-S')!
      const receipt: Receipt = {
        id: rid('RCPT-RECON'),
        kind: 'outteam-reconcile',
        orderId: order.id,
        applicationNo: order.applicationNo,
        scopeId: 'SCOPE-S',
        plotCode: rec.plotCode,
        plotName: rec.plotName,
        plotVersion: rec.plotVersion,
        quadratNo: rec.quadratNo,
        title: `对账纳入南坡独立出队登记 ${rec.registerNo}（领队 ${rec.leader} 签名）`,
        actor: order.reviewTeam,
        at: nowIso(),
        source: 'independent-outteam',
        refOutTeamId: rec.id,
        detail: '回执找回自独立出队登记，原派工与实际出队一致；不再重复派出南坡。',
      }
      addReceipt(state, receipt)
      rec.status = '已纳入发放回执'
      rec.reconciledReceiptId = receipt.id
      scope.state = '已出队'
      scope.outTeamId = rec.id
      scope.dispatchReceiptId = receipt.id
      created.push(receipt)
      logEvent(state, '出队回执对账', `独立出队登记 ${rec.registerNo} 纳入发放单，生成回执 ${receipt.id}（仅南坡那一份）。`, order.reviewTeam, order.id)
      recomputeStatus(order)
    }
  }
  if (created.length) {
    dispatchStore.write(state)
    outTeamStore.write(outState)
  }
  return ok(created.length ? `已对账纳入 ${created.length} 份南坡出队回执` : '没有待纳入的独立出队登记', created)
}

/* ------------------------------------------------------------------ */
/* 5. 南坡按原派工在发放页单独出队（无独立登记时的正向路径）            */
/* ------------------------------------------------------------------ */

export function dispatchSouthAlone(no: string, actor?: string): EcoResult<Receipt> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  if (!order.signReceiptId) return fail('复查组尚未签收原发放单，南坡不能单独出队')
  const scope = order.scopes.find((s) => s.scopeId === 'SCOPE-S')!
  if (scope.outTeamId || scope.dispatchReceiptId) {
    return fail(`南坡 ${scope.plotCode} 已经出队（回执 ${scope.dispatchReceiptId ?? scope.outTeamId}），不能重复派工`)
  }
  const check = scopeQualification(order, 'SCOPE-S')!
  if (!check.qualification.eligible) return fail(check.qualification.message)
  const receipt: Receipt = {
    id: rid('RCPT-S-DISP'),
    kind: 'scope-dispatch',
    orderId: order.id,
    applicationNo: order.applicationNo,
    scopeId: 'SCOPE-S',
    plotCode: scope.plotCode,
    plotName: scope.plotName,
    plotVersion: scope.plotVersion,
    quadratNo: scope.quadratNo,
    title: `南坡按原派工单独出队：${scope.quadratNo}（${scope.plotCode} ${scope.plotVersion}）`,
    actor: actor?.trim() || order.reviewTeam,
    at: nowIso(),
    source: 'review-dispatch',
  }
  addReceipt(state, receipt)
  scope.state = '已出队'
  scope.dispatchReceiptId = receipt.id
  recomputeStatus(order)
  logEvent(state, '南坡单独出队', `南坡范围按原派工出队，回执 ${receipt.id}；北坡仍待补验。`, receipt.actor, order.id)
  dispatchStore.write(state)
  return ok(`南坡已按原派工单独出队，回执 ${receipt.id}`, receipt)
}

/* ------------------------------------------------------------------ */
/* 6. 原批准人补证任务：必须存在「可领取」的补证任务，不能只显示待补验  */
/* ------------------------------------------------------------------ */

export function ensureApproverProofTask(no: string): EcoResult<EcoTask> {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const records = southOutRecords(order, outState)
  if (!records.length) return fail('南坡还没有实际出队登记，无法派发「收取原出队证明」补证任务')
  const existing = state.tasks.find((t) => t.orderId === order.id && t.kind === 'collect-outproof')
  if (existing) return ok(`补证任务 ${existing.id} 已存在（状态：${existing.status}，经办人：${existing.assignee}）`, existing)
  const rec = records[records.length - 1]
  const task: EcoTask = {
    id: rid('TASK-PROOF-S'),
    kind: 'collect-outproof',
    orderId: order.id,
    applicationNo: order.applicationNo,
    scopeId: 'SCOPE-S',
    title: `补证任务：原批准人向${ECO.southLeader}收取南坡原出队证明（${rec.registerNo}）`,
    assignee: order.approver,
    status: '待领取',
    createdAt: nowIso(),
    detail: `南坡领队 ${rec.leader} 已在独立出队登记 ${rec.registerNo} 签名；原批准人须实际收取原出队证明并回登记，任务可领取后才允许办理全单。`,
  }
  state.tasks.push(task)
  order.taskIds.push(task.id)
  logEvent(state, '补证任务派发', `向原批准人 ${order.approver} 派发可领取的补证任务 ${task.id}。`, order.approver, order.id)
  dispatchStore.write(state)
  return ok(`已为原批准人 ${order.approver} 生成可领取的补证任务 ${task.id}`, task)
}

export function claimApproverTask(taskRef: string, claimant?: string): EcoResult<EcoTask> {
  const state = dispatchStore.read()
  let task = state.tasks.find((t) => t.id === taskRef && t.kind === 'collect-outproof')
  if (!task) {
    const order = findOrder(state, taskRef)
    task = state.tasks.find((t) => t.orderId === order?.id && t.kind === 'collect-outproof')
  }
  if (!task) return fail('没有可领取的补证任务')
  if (task.status === '待领取') {
    task.status = '已领取'
    task.claimedBy = claimant?.trim() || task.assignee
    task.claimedAt = nowIso()
    logEvent(state, '补证任务领取', `${task.claimedBy} 领取补证任务 ${task.id}。`, task.claimedBy, task.orderId)
    dispatchStore.write(state)
    return ok(`补证任务已由 ${task.claimedBy} 领取`, task)
  }
  return ok(`补证任务 ${task.id} 已处于「${task.status}」`, task)
}

export interface CollectProofInput {
  taskId?: string
  evidenceNo: string
  note?: string
  collectedFrom?: string
}

export function recordCollectedOutProof(no: string, input: CollectProofInput): EcoResult<Proof> {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const task =
    state.tasks.find((t) => t.id === input.taskId && t.kind === 'collect-outproof') ||
    state.tasks.find((t) => t.orderId === order.id && t.kind === 'collect-outproof')
  if (!task) return fail('没有补证任务，请先让原批准人领取可领取的补证任务')
  if (task.status === '待领取') return fail('补证任务尚未领取，不能登记收取证明')
  const records = southOutRecords(order, outState)
  const rec = records[records.length - 1]
  if (!rec) return fail('缺少南坡独立出队登记，无法收取原出队证明')
  const evidenceNo = input.evidenceNo.trim()
  if (!evidenceNo) return fail('请填写原出队证明编号')
  const proof: Proof = {
    id: rid('PRF-S-OUT'),
    kind: 'south-outproof',
    orderId: order.id,
    applicationNo: order.applicationNo,
    scopeId: 'SCOPE-S',
    originalQuadratNo: rec.quadratNo,
    actualVerifier: input.collectedFrom?.trim() || rec.leader,
    result: '已收取',
    summary: input.note?.trim() || `原批准人 ${order.approver} 已向领队 ${rec.leader} 实际收取南坡原出队证明。`,
    evidenceNo,
    sourceOutTeamId: rec.id,
    submittedBy: task.claimedBy || order.approver,
    submittedAt: nowIso(),
  }
  state.proofs.push(proof)
  order.proofIds.push(proof.id)
  task.proofId = proof.id
  task.status = '已完成'
  task.completedAt = proof.submittedAt
  const receipt: Receipt = {
    id: rid('RCPT-PROOF'),
    kind: 'proof-collect',
    orderId: order.id,
    applicationNo: order.applicationNo,
    scopeId: 'SCOPE-S',
    plotCode: rec.plotCode,
    plotName: rec.plotName,
    plotVersion: rec.plotVersion,
    quadratNo: rec.quadratNo,
    title: `原批准人 ${order.approver} 收取南坡原出队证明 ${evidenceNo}（领队 ${rec.leader}）`,
    actor: task.claimedBy || order.approver,
    at: nowIso(),
    source: 'approver',
    refOutTeamId: rec.id,
    refProofId: proof.id,
  }
  addReceipt(state, receipt)
  logEvent(state, '原出队证明收取', receipt.title, receipt.actor, order.id)
  dispatchStore.write(state)
  return ok(`原出队证明 ${evidenceNo} 已收取并登记，补证任务完成`, proof)
}

/* ------------------------------------------------------------------ */
/* 7. 路径 A：核验人先续办北坡，南坡作为已出队历史（不重复派南坡）       */
/* ------------------------------------------------------------------ */

export function continueNorthOnly(no: string, actor?: string): EcoResult<Receipt> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const n = order.scopes.find((s) => s.scopeId === 'SCOPE-N')!
  if (n.continuationReceiptId) {
    return ok(`北坡已续办，回执 ${n.continuationReceiptId} 已存在`, findReceipt(state, n.continuationReceiptId))
  }
  if (order.wholeDispatchReceiptId) return fail('原整单已签发整体派工，北坡已随整单办理，不能再续办')
  const proof = northProof(order, state)
  if (!proof || proof.result !== '合格') return fail('北坡合格复测证明尚未回交，不能续办北坡')
  // 把独立登记的南坡回执对账为历史（只找回南坡那一份，绝不新建南坡派工）。
  reconcileOutTeams(order.applicationNo)
  const fresh = dispatchStore.read()
  const freshOrder = findOrder(fresh, order.applicationNo)!
  const nf = freshOrder.scopes.find((s) => s.scopeId === 'SCOPE-N')!
  const receipt: Receipt = {
    id: rid('RCPT-N-CONT'),
    kind: 'north-continuation',
    orderId: freshOrder.id,
    applicationNo: freshOrder.applicationNo,
    scopeId: 'SCOPE-N',
    plotCode: ECO.northPlotCode,
    plotName: ECO.sharedPlotName,
    plotVersion: ECO.northVersion,
    quadratNo: proof.originalQuadratNo,
    title: `北坡补验续办（仅北坡）：原样方 ${proof.originalQuadratNo}，实际核验人 ${proof.actualVerifier}，证明 ${proof.evidenceNo}`,
    actor: actor?.trim() || proof.actualVerifier,
    at: nowIso(),
    source: 'supplement',
    refProofId: proof.id,
    detail: '南坡已按独立出队登记 / 原派工作为已出队历史，本次不重复派出南坡。',
  }
  addReceipt(fresh, receipt)
  nf.state = '补验续办完成'
  nf.continuationReceiptId = receipt.id
  recomputeStatus(freshOrder)
  logEvent(fresh, '北坡续办', `北坡补验人 ${receipt.actor} 回交后只续办北坡，回执 ${receipt.id}；南坡保持已出队历史。`, receipt.actor, freshOrder.id)
  dispatchStore.write(fresh)
  return ok(`北坡续办完成，回执 ${receipt.id}；南坡未重复派工`, receipt)
}

/* ------------------------------------------------------------------ */
/* 8. 路径 B1：北坡补验回交后，原整单签一次整体派工（两件范围一起出队）  */
/* ------------------------------------------------------------------ */

export function issueWholeOrder(no: string, actor?: string): EcoResult<Receipt> {
  const state = dispatchStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  if (order.wholeDispatchReceiptId) {
    return ok(`原整单已签发整体派工（回执 ${order.wholeDispatchReceiptId}），仅签一次`, findReceipt(state, order.wholeDispatchReceiptId))
  }
  if (!order.signReceiptId) return fail('请先完成复查组签收，再签发整单整体派工')
  const proof = northProof(order, state)
  if (!proof || proof.result !== '合格') return fail('北坡合格复测证明回交后才能给原单签整体派工')
  const s = order.scopes.find((x) => x.scopeId === 'SCOPE-S')!
  const n = order.scopes.find((x) => x.scopeId === 'SCOPE-N')!
  if (s.outTeamId || s.dispatchReceiptId || state.receipts.some((r) => r.orderId === order.id && r.scopeId === 'SCOPE-S' && r.kind !== 'order-sign')) {
    return fail('南坡已经实际出队，不能再随整单重复派工；请改用「北坡续办」或「补证办结全单」')
  }
  if (n.continuationReceiptId) return fail('北坡已单独续办，不能再签整单派工')
  const sCheck = scopeQualification(order, 'SCOPE-S')!
  if (!sCheck.qualification.eligible) return fail(sCheck.qualification.message)
  const receipt: Receipt = {
    id: rid('RCPT-WHOLE'),
    kind: 'whole-dispatch',
    orderId: order.id,
    applicationNo: order.applicationNo,
    title: `原整单一次整体派工：北坡 ${ECO.northQuadrat}（补验合格，核验人 ${proof.actualVerifier}）+ 南坡 ${ECO.southQuadrat}`,
    actor: actor?.trim() || order.reviewTeam,
    at: nowIso(),
    source: 'review-dispatch',
    detail: `一次性覆盖两件范围：北坡 ${ECO.northPlotCode} ${ECO.northVersion}（凭补验证明 ${proof.id}）、南坡 ${ECO.southPlotCode} ${ECO.southVersion}（资格合格）。`,
    refProofId: proof.id,
  }
  addReceipt(state, receipt)
  order.wholeDispatchReceiptId = receipt.id
  order.wholeDispatchedAt = receipt.at
  order.wholeDispatchedBy = receipt.actor
  n.state = '整单已派工'
  n.dispatchReceiptId = receipt.id
  s.state = '整单已派工'
  s.dispatchReceiptId = receipt.id
  recomputeStatus(order)
  logEvent(state, '整单整体派工签发', `北坡补验回交后，原单 ${order.id} 签一次整体派工，回执 ${receipt.id}（不重复签发）。`, receipt.actor, order.id)
  dispatchStore.write(state)
  return ok(`原整单已签一次整体派工，回执 ${receipt.id}`, receipt)
}

/* ------------------------------------------------------------------ */
/* 9. 路径 B2：批准人收取南坡原出队证明后办全单（引用既有出队，不重派）  */
/* ------------------------------------------------------------------ */

export function closeFullOrderWithProof(no: string, actor?: string): EcoResult<Receipt> {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const order = findOrder(state, no)
  if (!order) return fail(`没有找到原申请编号为「${no}」的样方发放单`)
  const existing = state.receipts.find((r) => r.orderId === order.id && r.kind === 'order-close')
  if (existing) return ok(`全单已办结，回执 ${existing.id} 已存在`, existing)
  const north = northProof(order, state)
  if (!north || north.result !== '合格') return fail('北坡合格复测证明尚未回交，不能办结全单')
  const collectTask = state.tasks.find((t) => t.orderId === order.id && t.kind === 'collect-outproof')
  const collectedProof = state.proofs.find((p) => p.orderId === order.id && p.kind === 'south-outproof')
  if (!collectTask || collectTask.status !== '已完成' || !collectedProof) {
    return fail('原批准人须先领取补证任务并实际收取南坡原出队证明，才能办理全单')
  }
  // 对账南坡独立出队登记为历史回执（不新建派工）。
  reconcileOutTeams(order.applicationNo)
  const fresh = dispatchStore.read()
  const freshOrder = findOrder(fresh, order.applicationNo)!
  const southRec = southOutRecords(freshOrder, outTeamStore.read())[0]
  const receipt: Receipt = {
    id: rid('RCPT-CLOSE'),
    kind: 'order-close',
    orderId: freshOrder.id,
    applicationNo: freshOrder.applicationNo,
    title: `全单办结：南坡凭独立出队登记 ${southRec?.registerNo ?? '—'} 与原出队证明 ${collectedProof.evidenceNo}，北坡凭合格补验证明（实际核验人 ${north.actualVerifier}）`,
    actor: actor?.trim() || freshOrder.approver,
    at: nowIso(),
    source: 'approver',
    refOutTeamId: southRec?.id,
    refProofId: north.id,
    detail: '南坡沿用领队签名的独立出队记录，未再次派工；北坡补验落到具名核验人。',
  }
  addReceipt(fresh, receipt)
  const n = freshOrder.scopes.find((s) => s.scopeId === 'SCOPE-N')!
  const s = freshOrder.scopes.find((x) => x.scopeId === 'SCOPE-S')!
  n.state = '已办结'
  s.state = '已办结'
  recomputeStatus(freshOrder)
  freshOrder.status = '已办结'
  logEvent(fresh, '全单办结', `原批准人 ${receipt.actor} 凭南坡原出队证明与北坡合格补验证明办结原单，回执 ${receipt.id}；两种范围均未重复派工。`, receipt.actor, freshOrder.id)
  dispatchStore.write(fresh)
  return ok(`全单已办结，回执 ${receipt.id}；南坡未重复派出`, receipt)
}

/* ------------------------------------------------------------------ */
/* 10. 只读视图模型（页面渲染 / 验收核对）                              */
/* ------------------------------------------------------------------ */

export interface OrderDetail {
  order: DispatchOrder
  tasks: EcoTask[]
  proofs: Proof[]
  receipts: Receipt[]
  events: DispatchState['events']
  outTeams: OutTeamRecord[]
  northCheck: ReturnType<typeof scopeQualification>
  southCheck: ReturnType<typeof scopeQualification>
}

export function getOrderDetail(no: string): OrderDetail | null {
  const state = dispatchStore.read()
  const outState = outTeamStore.read()
  const order = findOrder(state, no)
  if (!order) return null
  return {
    order,
    tasks: state.tasks.filter((t) => t.orderId === order.id),
    proofs: state.proofs.filter((p) => p.orderId === order.id),
    receipts: state.receipts.filter((r) => r.orderId === order.id),
    events: state.events.filter((e) => e.orderId === order.id).slice().reverse(),
    outTeams: southOutRecords(order, outState),
    northCheck: scopeQualification(order, 'SCOPE-N'),
    southCheck: scopeQualification(order, 'SCOPE-S'),
  }
}

export function listOrders(): DispatchOrder[] {
  return dispatchStore.read().orders
}

/** 供轻量样方页在不加载完整引擎时读取发放单概要。 */
export function peekDispatchSummary(): { exists: boolean; order?: DispatchOrder; state?: DispatchState } {
  const state = dispatchStore.read()
  return { exists: state.orders.length > 0, order: state.orders[0], state }
}

/** 校验某个样地编号当前是否已撤回（供并发场景的最终核对）。 */
export function plotStatusOfCode(code: string): QualRow | null {
  return findPlotByCode(entriesPlots(), code)
}
