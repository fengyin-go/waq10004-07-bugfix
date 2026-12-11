/** 样方发放单 / 复查交付工作流的领域类型。 */

export type ScopeId = 'SCOPE-N' | 'SCOPE-S'

export type ScopeState =
  | '待办理'
  | '待补验'
  | '补验任务已领取'
  | '补验已回交'
  | '撤回冻结'
  | '已出队'
  | '补验续办完成'
  | '整单已派工'
  | '已办结'

export type TaskKind = 'north-supplement' | 'collect-outproof'

export type TaskStatus = '待领取' | '已领取' | '已回交' | '已完成'

export type ProofResult = '合格' | '不合格'

export type ReceiptKind =
  | 'order-sign' // 复查组签收原发放单
  | 'scope-dispatch' // 按原派工单独出队（南坡）
  | 'whole-dispatch' // 原整单一次整体派工
  | 'north-continuation' // 北坡补验后只续办北坡
  | 'outteam-reconcile' // 独立出队登记被发放页对账纳入
  | 'proof-collect' // 原批准人收取南坡原出队证明
  | 'order-close' // 凭补证办结全单（不重复派南坡）

export interface ScopeInfo {
  scopeId: ScopeId
  segment: string // 北坡 / 南坡
  plotCode: string // 精确样地编号（登记号对应的真实样地）
  plotName: string // 两块同名样地共用的名称
  plotVersion: string // 受理 / 发放时使用的生效版本（快照）
  quadratNo: string // 原样方号
  region: string
  authorizedAtApplication: boolean // 原申请受理时该区段是否有授权
}

export interface OrderScope extends ScopeInfo {
  state: ScopeState
  /** 正常发放 / 派工回执（ECO-P-17 撤回后不允许为北坡新建）。 */
  dispatchReceiptId?: string
  /** 关联的独立出队登记编号记录。 */
  outTeamId?: string
  supplementTaskId?: string
  proofId?: string
  continuationReceiptId?: string
}

export interface EcoTask {
  id: string
  kind: TaskKind
  orderId: string
  applicationNo: string
  scopeId: ScopeId
  title: string
  /** 发放 / 建任务时指定的具名经办人（不是模糊角色）。 */
  assignee: string
  status: TaskStatus
  createdAt: string
  claimedBy?: string
  claimedAt?: string
  completedAt?: string
  proofId?: string
  detail?: string
}

export interface Proof {
  id: string
  kind: 'north-retest' | 'south-outproof'
  orderId: string
  applicationNo: string
  scopeId: ScopeId
  /** 回交证明必须载明的原样方号。 */
  originalQuadratNo: string
  /** 证明上的实际核验人 / 证明收取对象。 */
  actualVerifier: string
  result: ProofResult | '已收取'
  summary: string
  evidenceNo?: string
  sourceOutTeamId?: string
  submittedBy: string
  submittedAt: string
}

export interface Receipt {
  id: string
  kind: ReceiptKind
  orderId: string
  applicationNo: string
  scopeId?: ScopeId
  /** 回执快照里的原样地编号 / 版本 / 样方号，供已办复查核对。 */
  plotCode?: string
  plotName?: string
  plotVersion?: string
  quadratNo?: string
  title: string
  actor: string
  at: string
  source: 'review-sign' | 'review-dispatch' | 'independent-outteam' | 'supplement' | 'approver'
  refOutTeamId?: string
  refProofId?: string
  detail?: string
}

export interface OutTeamRecord {
  id: string
  registerNo: string
  orderId: string
  applicationNo: string
  scopeId: ScopeId
  segment: string
  plotCode: string
  plotName: string
  plotVersion: string
  quadratNo: string
  /** 南坡领队的实际签名（独立出队登记）。 */
  leader: string
  teamNote?: string
  signedAt: string
  status: '已签名出队' | '已纳入发放回执'
  reconciledReceiptId?: string
}

export interface EcoEvent {
  id: string
  at: string
  orderId?: string
  type: string
  text: string
  actor?: string
}

export type OrderStatus =
  | '待签收'
  | '已签收'
  | '部分办理中'
  | '南坡已出队待北坡补验'
  | '北坡补验已回交'
  | '北坡续办完成'
  | '整单已签发'
  | '已办结'

export interface DispatchOrder {
  id: string
  applicationNo: string
  title: string
  applicant: string
  approver: string
  recipient: string
  reviewTeam: string
  createdAt: string
  bothSegmentsAuthorized: boolean
  recipientAgreedMissingSupplement: boolean
  status: OrderStatus
  signReceiptId?: string
  signedAt?: string
  signedBy?: string
  wholeDispatchReceiptId?: string
  wholeDispatchedAt?: string
  wholeDispatchedBy?: string
  scopes: OrderScope[]
  taskIds: string[]
  receiptIds: string[]
  proofIds: string[]
  eventIds: string[]
}

export interface DispatchState {
  version: 1
  seededAt: string
  orders: DispatchOrder[]
  tasks: EcoTask[]
  proofs: Proof[]
  receipts: Receipt[]
  events: EcoEvent[]
}

export interface OutTeamState {
  version: 1
  seededAt: string
  records: OutTeamRecord[]
}
