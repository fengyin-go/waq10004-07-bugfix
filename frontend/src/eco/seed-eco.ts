import type { EntryRow } from '@/data/types'
import type { DispatchState, OutTeamState } from './types'

/**
 * ECO-P-17 验收场景的固定台账常量。
 * 验收脚本可以从页面上读到这些编号；同名南坡地块编号独立，绝不参与模糊替代。
 */
export const ECO = {
  today: '2026-12-11',
  applicationNo: 'ECO-APPLY-20261211-01',
  orderId: 'ECO-FA-20261211-01',
  orderTitle: '北岭植被监测样地 · 植被样方发放单（北坡+南坡两件范围）',
  sharedPlotName: '北岭植被监测样地',
  northPlotCode: 'ECO-P-17',
  southPlotCode: 'ECO-P-18',
  northRegion: '北坡',
  southRegion: '南坡',
  northVersion: 'V2026.09-北坡版',
  southVersion: 'V2026.10-南坡版',
  northQuadrat: 'ECO-P-17-Q1',
  southQuadrat: 'ECO-P-18-Q1',
  northExtraQuadrat: 'ECO-P-18-Q2',
  northVerifier: '沈砚',
  southLeader: '陆南',
  approver: '顾衡',
  reviewSigner: '周禾',
  recipient: '许青',
  applicant: '生态监测站 · 植被样方组',
} as const

const NOW = '2026-12-11T08:40:00+08:00'

/** 注入标准 `eco-monitor:entries` 的样地行（两块同名、编号不同）。 */
export const ECO_PLOT_ROWS: EntryRow[] = [
  {
    id: 4,
    status: '已确认',
    pending: false,
    abnormal: false,
    样地编号: ECO.northPlotCode,
    样地类型: ECO.sharedPlotName,
    所在区域: ECO.northRegion,
    登记编号: ECO.northPlotCode,
    负责人: '韩峙（北坡地块负责人）',
    生效版本: ECO.northVersion,
    附注: '与南坡 ECO-P-18 同名；验收中先落地撤回，其未领样方发放件不得继续派出',
    登记日期: ECO.today,
  },
  {
    id: 5,
    status: '已确认',
    pending: false,
    abnormal: false,
    样地编号: ECO.southPlotCode,
    样地类型: ECO.sharedPlotName,
    所在区域: ECO.southRegion,
    登记编号: ECO.southPlotCode,
    负责人: '桑禾（南坡地块负责人）',
    生效版本: ECO.southVersion,
    附注: '同名有效旁地，登记号独立，可凭原发放单南坡范围独立领取出队',
    登记日期: ECO.today,
  },
]

/** 三个当日登记的植被样方（ECO-P-17-Q1 是资格错位的焦点）。 */
export const ECO_QUADRAT_ROWS: EntryRow[] = [
  {
    id: 4,
    status: '待确认',
    pending: true,
    abnormal: false,
    样方编号: ECO.northQuadrat,
    植被类型: '高寒草甸（北坡）',
    盖度: '78%',
    登记编号: ECO.northPlotCode,
    负责人: `${ECO.recipient}（领用人）`,
    生效版本: ECO.northVersion,
    附注: '2026-12-11 当日登记；登记号 ECO-P-17 对应北坡真实样地，撤回后不得确认',
    登记日期: ECO.today,
  },
  {
    id: 5,
    status: '待确认',
    pending: true,
    abnormal: false,
    样方编号: ECO.southQuadrat,
    植被类型: '高寒草甸（南坡）',
    盖度: '82%',
    登记编号: ECO.southPlotCode,
    负责人: `${ECO.recipient}（领用人）`,
    生效版本: ECO.southVersion,
    附注: '2026-12-11 当日登记；南坡有效地块，可按原派工单独出队',
    登记日期: ECO.today,
  },
  {
    id: 6,
    status: '草稿',
    pending: true,
    abnormal: false,
    样方编号: ECO.northExtraQuadrat,
    植被类型: '高寒草甸（南坡复样）',
    盖度: '74%',
    登记编号: ECO.southPlotCode,
    负责人: `${ECO.recipient}（领用人）`,
    生效版本: ECO.southVersion,
    附注: '2026-12-11 当日登记；南坡第二样方',
    登记日期: ECO.today,
  },
]

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 首开复查入口时播种：同一笔发放单含北坡 / 南坡两件范围 + 一项可领取的北坡补验任务。 */
export function buildInitialDispatch(): DispatchState {
  return clone<DispatchState>({
    version: 1,
    seededAt: NOW,
    orders: [
      {
        id: ECO.orderId,
        applicationNo: ECO.applicationNo,
        title: ECO.orderTitle,
        applicant: ECO.applicant,
        approver: ECO.approver,
        recipient: ECO.recipient,
        reviewTeam: ECO.reviewSigner,
        createdAt: '2026-12-11T08:10:00+08:00',
        bothSegmentsAuthorized: true,
        recipientAgreedMissingSupplement: true,
        status: '待签收',
        scopes: [
          {
            scopeId: 'SCOPE-N',
            segment: ECO.northRegion,
            plotCode: ECO.northPlotCode,
            plotName: ECO.sharedPlotName,
            plotVersion: ECO.northVersion,
            quadratNo: ECO.northQuadrat,
            region: ECO.northRegion,
            authorizedAtApplication: true,
            state: '待补验',
            supplementTaskId: 'TASK-N-SUPP-01',
          },
          {
            scopeId: 'SCOPE-S',
            segment: ECO.southRegion,
            plotCode: ECO.southPlotCode,
            plotName: ECO.sharedPlotName,
            plotVersion: ECO.southVersion,
            quadratNo: ECO.southQuadrat,
            region: ECO.southRegion,
            authorizedAtApplication: true,
            state: '待办理',
          },
        ],
        taskIds: ['TASK-N-SUPP-01'],
        receiptIds: [],
        proofIds: [],
        eventIds: ['EVT-APP-01', 'EVT-ISSUE-01', 'EVT-TASK-N-01'],
      },
    ],
    tasks: [
      {
        id: 'TASK-N-SUPP-01',
        kind: 'north-supplement',
        orderId: ECO.orderId,
        applicationNo: ECO.applicationNo,
        scopeId: 'SCOPE-N',
        title: `北坡缺段补验任务：复测原样方 ${ECO.northQuadrat}`,
        assignee: ECO.northVerifier,
        status: '待领取',
        createdAt: NOW,
        detail:
          '原申请受理时北坡区段已授权，领用人已同意缺段补验；发放时向具名核验人派发，须按原申请编号在补验入口实领，回交证明须载明原样方号与实际核验人。',
      },
    ],
    proofs: [],
    receipts: [],
    events: [
      {
        id: 'EVT-APP-01',
        at: '2026-12-11T08:05:00+08:00',
        orderId: ECO.orderId,
        type: '原申请受理',
        text: `原申请 ${ECO.applicationNo} 受理：北坡 ${ECO.northPlotCode} 与南坡 ${ECO.southPlotCode} 两个区段均有授权；领用人 ${ECO.recipient} 同意缺段补验。`,
        actor: ECO.applicant,
      },
      {
        id: 'EVT-ISSUE-01',
        at: '2026-12-11T08:30:00+08:00',
        orderId: ECO.orderId,
        type: '样方发放',
        text: `发放单 ${ECO.orderId} 开立，含两件范围：北坡 ${ECO.northQuadrat}（${ECO.northPlotCode} ${ECO.northVersion}）、南坡 ${ECO.southQuadrat}（${ECO.southPlotCode} ${ECO.southVersion}）。`,
        actor: ECO.approver,
      },
      {
        id: 'EVT-TASK-N-01',
        at: NOW,
        orderId: ECO.orderId,
        type: '补验任务派发',
        text: `向北坡具名核验人 ${ECO.northVerifier} 派发可领取的北坡补验任务 TASK-N-SUPP-01；仅有「待补验」状态而无可领取任务不算办理。`,
        actor: ECO.approver,
      },
    ],
  })
}

export function buildInitialOutTeams(): OutTeamState {
  return clone<OutTeamState>({ version: 1, seededAt: NOW, records: [] })
}
