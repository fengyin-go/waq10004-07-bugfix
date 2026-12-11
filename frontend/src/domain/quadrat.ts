import type { EntryRow } from '@/data/types'
import { qualificationOf, type QualRow } from '@/eco/qualification'

export const MODULE = 'quadrat'
export const ENTITY = '植被样方'
export const NAME = '植被样方'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["样方编号", "植被类型", "盖度", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["样方编号", "植被类型", "盖度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 植被样方动作资格规则（在状态落盘前执行）。
 * 「确认记录」会把样方写成已确认，必须核对登记号对应的真实样地当前状态：
 * 样地已撤回 / 未确认一律拒绝；同名有效旁地不得替代。
 * 返回 null 表示放行，返回字符串为拒绝原因。
 */
export function guardAction(
  action: string,
  row: EntryRow,
  ctx: { plots: EntryRow[] },
): string | null {
  if (action !== '确认记录') return null
  const result = qualificationOf(row as QualRow, ctx.plots as QualRow[])
  return result.eligible ? null : result.message
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
