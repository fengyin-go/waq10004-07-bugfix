/**
 * 样方 — 监测样地资格核对（框架无关，Vue 工作台与轻量复查台共用）。
 *
 * 核心纪律：
 * 1. 样方只按「登记号 / 显式关联编号 / 样方编号前缀」精确找到登记号对应的真实样地；
 * 2. 同名地块（例如两块都叫「北岭植被监测样地」，一块 ECO-P-17 已撤回、一块南坡 ECO-P-18 有效）
 *    永远不能互相替代；
 * 3. 真实样地已撤回 / 未确认时，样方不得确认记录、不得作为未领件继续派出。
 */

export type QualRow = Record<string, unknown>

export interface ResolvedPlot {
  plot: QualRow | null
  match: 'explicit' | 'register-no' | 'code-prefix' | 'none'
  /** 参与精确匹配的候选编号（便于界面说明为什么没有用同名地块）。 */
  candidates: string[]
}

export interface Qualification {
  eligible: boolean
  /** 给操作人 / 验收脚本看的中文结论。 */
  message: string
  plot: QualRow | null
  plotCode: string
  plotVersion: string
  plotName: string
  match: ResolvedPlot['match']
  sameNamePlots: QualRow[]
}

export function text(row: QualRow | null | undefined, field: string): string {
  if (!row) return ''
  const value = row[field]
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 编号比较：去空白、大小写不敏感（ECO-P-17 与 eco-p-17 视为同一编号）。 */
export function normCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, '')
}

export function plotCodeOf(plot: QualRow): string {
  return text(plot, '样地编号') || text(plot, '登记编号')
}

export function plotRegisterOf(plot: QualRow): string {
  return text(plot, '登记编号') || text(plot, '样地编号')
}

/** 同名展示名：优先扩展字段「样地名称」，否则用既有「样地类型」，再退到「所在区域」。 */
export function plotNameOf(plot: QualRow): string {
  return text(plot, '样地名称') || text(plot, '样地类型') || text(plot, '所在区域')
}

/**
 * 从样方行推导它指向真实样地的精确编号候选：
 * - 显式「关联样地编号」（若数据里带了）；
 * - 样方「登记编号」（业务约定里登记号对应样地编号 / 样地登记号）；
 * - 样方编号去掉末尾样方序号段：ECO-P-17-Q1 -> ECO-P-17；ECO-P-17-Q2 -> ECO-P-17。
 */
export function quadratPlotCandidates(quadrat: QualRow): string[] {
  const candidates: string[] = []
  const push = (raw: unknown) => {
    const code = normCode(raw)
    if (code && !candidates.includes(code)) candidates.push(code)
  }
  push(quadrat['关联样地编号'])
  push(quadrat['样地编号'])
  push(quadrat['登记编号'])
  const quadratNo = text(quadrat, '样方编号')
  if (quadratNo) {
    const upper = quadratNo.trim().toUpperCase()
    // ECO-P-17-Q1 / ECO-P-17-Q-01 / ECO-P-17.1 都回落到 ECO-P-17
    const stripped = upper
      .replace(/[-_._]?Q(?:UAD)?[-_]?\d+[A-Z]?$/, '')
      .replace(/[-.]Q?\d+$/, '')
    if (stripped && stripped !== upper) push(stripped)
    // 形如 ECO-P-17-Q1：取最后一个 '-' 之前的整段
    const dash = upper.lastIndexOf('-')
    if (dash > 0) push(upper.slice(0, dash))
  }
  return candidates
}

function exactPlotMatch(plots: QualRow[], code: unknown): QualRow | null {
  const target = normCode(code)
  if (!target) return null
  return (
    plots.find((p) => normCode(text(p, '样地编号')) === target) ||
    plots.find((p) => normCode(text(p, '登记编号')) === target) ||
    null
  )
}

/** 只做精确编号解析；绝不按名称 / 区域模糊兜底。 */
export function resolveLinkedPlot(quadrat: QualRow, plots: QualRow[]): ResolvedPlot {
  const candidates = quadratPlotCandidates(quadrat)
  const explicit = normCode(quadrat['关联样地编号'] ?? quadrat['样地编号'])
  if (explicit) {
    const plot = exactPlotMatch(plots, explicit)
    if (plot) return { plot, match: 'explicit', candidates }
  }
  const register = normCode(quadrat['登记编号'])
  if (register) {
    const plot = exactPlotMatch(plots, register)
    if (plot) return { plot, match: 'register-no', candidates }
  }
  const quadratNo = text(quadrat, '样方编号')
  if (quadratNo) {
    const upper = quadratNo.trim().toUpperCase()
    const prefixes = [
      upper.replace(/[-_._]?Q(?:UAD)?[-_]?\d+[A-Z]?$/, ''),
      upper.replace(/[-.]Q?\d+$/, ''),
      upper.lastIndexOf('-') > 0 ? upper.slice(0, upper.lastIndexOf('-')) : '',
    ].map(normCode).filter(Boolean)
    for (const prefix of prefixes) {
      if (prefix === normCode(upper)) continue
      const plot = exactPlotMatch(plots, prefix)
      if (plot) return { plot, match: 'code-prefix', candidates }
    }
  }
  return { plot: null, match: 'none', candidates }
}

export function sameNamePlotsOf(plot: QualRow | null, plots: QualRow[]): QualRow[] {
  if (!plot) return []
  const name = plotNameOf(plot)
  if (!name) return []
  return plots.filter((p) => plotNameOf(p) === name)
}

/** 计算样方当前的确认资格。任何写入「已确认」的动作都必须先过这里。 */
export function qualificationOf(quadrat: QualRow, plots: QualRow[]): Qualification {
  const resolved = resolveLinkedPlot(quadrat, plots)
  const plot = resolved.plot
  const plotCode = plot ? plotCodeOf(plot) : ''
  const plotVersion = plot ? text(plot, '生效版本') : ''
  const plotName = plot ? plotNameOf(plot) : ''
  const sameNamePlots = sameNamePlotsOf(plot, plots)
  const sameNameOther = sameNamePlots.filter((p) => plotCodeOf(p) !== plotCode)

  if (!plot) {
    const tried = resolved.candidates.join('、') || text(quadrat, '登记编号') || text(quadrat, '样方编号')
    return {
      eligible: false,
      message: `资格不符：登记号 ${tried} 没有对应的真实监测样地；不得用同名地块替代确认`,
      plot: null,
      plotCode: '',
      plotVersion: '',
      plotName: '',
      match: 'none',
      sameNamePlots,
    }
  }

  const status = text(plot, 'status')
  const neighborNote =
    sameNameOther.length > 0
      ? `；同名有效旁地 ${sameNameOther.map(plotCodeOf).join('、')} 登记号不同，不能替代 ${plotCode}`
      : ''

  if (status === '已撤回') {
    return {
      eligible: false,
      message: `资格不符：样方 ${text(quadrat, '样方编号') || '—'} 登记号对应的真实样地 ${plotCode} 已撤回（使用版本 ${plotVersion || '未登记'}），不能确认记录或继续派出${neighborNote}`,
      plot,
      plotCode,
      plotVersion,
      plotName,
      match: resolved.match,
      sameNamePlots,
    }
  }
  if (status !== '已确认') {
    return {
      eligible: false,
      message: `资格不符：真实样地 ${plotCode} 当前状态为「${status || '未知'}」，尚未确认，样方不能确认记录`,
      plot,
      plotCode,
      plotVersion,
      plotName,
      match: resolved.match,
      sameNamePlots,
    }
  }
  return {
    eligible: true,
    message: `资格合格：真实样地 ${plotCode} 已确认（版本 ${plotVersion || '未登记'}）${neighborNote}`,
    plot,
    plotCode,
    plotVersion,
    plotName,
    match: resolved.match,
    sameNamePlots,
  }
}

/** 仅按编号找样地行（供发放单把登记号落到真实样地，禁止按名称兜底）。 */
export function findPlotByCode(plots: QualRow[], code: unknown): QualRow | null {
  return exactPlotMatch(plots, code)
}
