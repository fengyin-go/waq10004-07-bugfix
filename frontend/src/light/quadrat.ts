/**
 * 植被样方 · 资格确认轻量台（独立多页入口）。
 * 只静态依赖无框架的资格核对模块；发放单引擎在点击领取时才动态加载，
 * 因此「确认记录」入口初次可用前的脚本传输保持在 40000 字节以内。
 * 与 Vue 工作台共用 localStorage `eco-monitor:entries` / `eco-monitor:dispatch:v1`。
 */
import './light.css'
import { qualificationOf } from '../eco/qualification'
import { readJsonKey, writeJsonKey, ENTRIES_KEY, DISPATCH_KEY } from '../eco/kv-store'
import { ECO_PLOT_ROWS, ECO_QUADRAT_ROWS, ECO } from '../eco/seed-eco'

const FIELDS = ['样方编号', '植被类型', '盖度', '登记编号', '负责人', '生效版本', '附注']
const FILTER_FIELDS = FIELDS.slice(0, 3)
const STATUSES = ['草稿', '待确认', '已确认', '已撤回']
const ACTIONS = ['确认记录', '提交确认', '撤回记录']
const TARGET: Record<string, string> = { 确认记录: '已确认', 提交确认: '待确认', 撤回记录: '已撤回' }
const NEGATIVE = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

interface Row {
  id: number
  status: string
  pending?: boolean
  abnormal?: boolean
  [field: string]: string | number | boolean | undefined
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function readEntriesObject(): Record<string, Row[]> {
  let obj: Record<string, Row[]> | null = null
  try {
    const raw = window.localStorage.getItem(ENTRIES_KEY)
    if (raw) obj = JSON.parse(raw) as Record<string, Row[]>
  } catch {
    obj = null
  }
  if (!obj || !Array.isArray(obj.quadrat) || !Array.isArray(obj.plot)) {
    obj = { plot: clone(ECO_PLOT_ROWS) as unknown as Row[], quadrat: clone(ECO_QUADRAT_ROWS) as unknown as Row[] }
    try {
      window.localStorage.setItem(ENTRIES_KEY, JSON.stringify(obj))
    } catch {
      /* 存储不可用时仅本页内存生效 */
    }
  }
  return obj
}

let entries = readEntriesObject()
let filters: Record<string, string> = {}
let alertMessage = ''
let alertKind: 'error' | 'success' | 'info' = 'info'

const $ = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector)
  if (!el) throw new Error(`缺少页面节点 ${selector}`)
  return el
}

function currentQuadratRows(): Row[] {
  return readJsonKey<Row[]>(ENTRIES_KEY, 'quadrat', [])
}
function currentPlotRows(): Row[] {
  return readJsonKey<Row[]>(ENTRIES_KEY, 'plot', [])
}

function showAlert(message: string, kind: 'error' | 'success' | 'info' = 'info'): void {
  alertMessage = message
  alertKind = kind
  renderAlert()
}

function renderAlert(): void {
  const slot = $('#alert-slot')
  if (!alertMessage) {
    slot.innerHTML = ''
    return
  }
  slot.innerHTML = `<div class="alert ${alertKind === 'error' ? 'error' : alertKind === 'success' ? 'success' : 'info'}" role="alert" data-testid="action-error">${escapeHtml(alertMessage)}</div>`
}

function filteredRows(): Row[] {
  const active = Object.entries(filters).filter(([, v]) => v.trim() !== '')
  if (!active.length) return entries.quadrat
  return entries.quadrat.filter((row) =>
    active.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

function statusBadge(status: string): string {
  const cls = status === '已确认' ? 'green' : status === '已撤回' ? 'red' : status === '待确认' ? 'amber' : 'gray'
  return `<span class="badge ${cls}" data-status-badge="${escapeHtml(status)}">${escapeHtml(status)}</span>`
}

function renderTable(): void {
  const rows = filteredRows()
  const plots = currentPlotRows()
  const head = FIELDS.map((f) => `<th>${escapeHtml(f)}</th>`).join('')
  const body = rows
    .map((row) => {
      const qual = qualificationOf(row as unknown as Record<string, unknown>, plots as unknown as Record<string, unknown>[])
      const qualBadge = qual.eligible
        ? '<span class="badge green">样地资格合格</span>'
        : qual.match === 'none'
          ? `<span class="badge gray" title="${escapeHtml(qual.message)}">未匹配登记样地</span>`
          : `<span class="badge red" data-testid="qual-${row.id}" title="${escapeHtml(qual.message)}">资格失效</span>`
      const cells = FIELDS.map((f) => `<td>${escapeHtml(row[f] ?? '—')}</td>`).join('')
      const actions = ACTIONS.map(
        (action) =>
          `<button type="button" class="btn small" data-act="row-action" data-action="${escapeHtml(action)}" data-id="${Number(row.id)}" data-testid="action-${row.id}-${escapeHtml(action)}">${escapeHtml(action)}</button>`,
      ).join('')
      return `<tr data-testid="row-${row.id}" data-status="${escapeHtml(String(row.status))}">
        ${cells}
        <td>${statusBadge(String(row.status))}<div style="margin-top:4px">${qualBadge}</div></td>
        <td><div style="display:flex;gap:6px;flex-wrap:wrap">${actions}</div></td>
      </tr>`
    })
    .join('')
  $('#table-wrap').innerHTML = `
    <div class="table-scroll">
      <table class="data" data-module-table="quadrat">
        <thead><tr>${head}<th>当前状态</th><th>可执行动作</th></tr></thead>
        <tbody>${body || `<tr><td colspan="${FIELDS.length + 2}" class="muted" style="text-align:center;padding:24px">暂无植被样方数据</td></tr>`}</tbody>
      </table>
    </div>
    <p class="muted" style="margin:8px 2px 0">共 ${rows.length} 条（台账共 ${entries.quadrat.length} 条）；确认记录前强制核对登记号对应的真实样地，同名旁地不替代。</p>`
}

function renderToolbar(): void {
  $('#toolbar').innerHTML = `
    <form class="row" id="filter-form" style="margin:0">
      ${FILTER_FIELDS.map(
        (field) => `
        <div class="field">
          <label for="filter-${field}">${escapeHtml(field)}</label>
          <input id="filter-${field}" data-testid="filter-${field}" data-filter="${escapeHtml(field)}" placeholder="按${escapeHtml(field)}检索" value="${escapeHtml(filters[field] ?? '')}" />
        </div>`,
      ).join('')}
      <button class="btn primary" type="submit" data-testid="query">查询</button>
      <button class="btn" type="button" id="reset-filters" data-testid="reset">重置条件</button>
    </form>
    <div class="row" style="margin-left:auto">
      <button class="btn primary" type="button" id="open-create" data-testid="open-create">登记植被样方</button>
      <button class="btn" type="button" id="export-csv" data-testid="export">导出植被样方清单</button>
    </div>`
}

interface DispatchPeek {
  applicationNo?: string
  orderId?: string
  status?: string
  signReceiptId?: string
}

function peekDispatch(): DispatchPeek | null {
  try {
    const raw = window.localStorage.getItem(DISPATCH_KEY)
    if (!raw) return null
    const state = JSON.parse(raw) as { orders?: Array<{ applicationNo: string; id: string; status: string; signReceiptId?: string }> }
    const order = state.orders?.[0]
    if (!order) return null
    return { applicationNo: order.applicationNo, orderId: order.id, status: order.status, signReceiptId: order.signReceiptId }
  } catch {
    return null
  }
}

function renderDispatchCard(): void {
  const card = $('#dispatch-card')
  const peek = peekDispatch()
  const appNo = peek?.applicationNo || ECO.applicationNo
  card.innerHTML = `
    <div class="card" data-testid="dispatch-card">
      <h2>样方发放单 · 复查交付</h2>
      <div class="row" style="justify-content:space-between">
        <div>
          <div class="muted">原申请编号</div>
          <div class="mono" data-testid="dispatch-app-no">${escapeHtml(appNo)}</div>
          <div class="muted" style="margin-top:6px">发放单号：<span class="mono">${escapeHtml(peek?.orderId || ECO.orderId)}</span>　当前状态：
            <span class="badge ${peek?.signReceiptId ? 'green' : 'blue'}" data-testid="dispatch-status">${escapeHtml(peek?.status || '待签收（首次打开复查入口时建账）')}</span>
          </div>
        </div>
        <div class="row">
          <button class="btn primary" type="button" id="light-sign-order" data-testid="light-sign-order">复查组签收 / 领取原发放单</button>
          <a class="btn" href="/review.html?no=${encodeURIComponent(appNo)}" data-testid="open-review-from-quadrat">进入复查入口办核验</a>
          <a class="btn" href="/outteam.html?no=${encodeURIComponent(appNo)}" data-testid="open-outteam-from-quadrat">南坡出队登记</a>
        </div>
      </div>
      <p class="muted" style="margin-bottom:0">北坡范围 ${ECO.northQuadrat}（${ECO.northPlotCode}）样地撤回后，未领件不能继续派出；北坡具名核验人 ${ECO.northVerifier} 的补验任务在复查入口按原申请编号实领。</p>
    </div>`
  $('#light-sign-order').addEventListener('click', async () => {
    const btn = $('#light-sign-order') as HTMLButtonElement
    btn.disabled = true
    try {
      // 动态加载完整工作流引擎：不占用「确认入口可用前」的脚本传输预算。
      const engine = await import('../eco/engine')
      const result = engine.signOrder(appNo)
      showAlert(result.message, result.ok ? 'success' : 'error')
      renderDispatchCard()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : '签收失败', 'error')
    } finally {
      const again = document.querySelector<HTMLButtonElement>('#light-sign-order')
      if (again) again.disabled = false
    }
  })
}

function renderCreateModal(): void {
  const modal = $('#create-modal')
  modal.innerHTML = `
    <div class="modal-backdrop" data-testid="create-modal">
      <form class="modal" id="create-form">
        <h3>登记植被样方</h3>
        <div class="form-grid">
          ${FIELDS.map(
            (field) => `
            <div class="field">
              <label for="create-${field}">${escapeHtml(field)}${FIELDS.slice(0, 3).includes(field) ? ' *' : ''}</label>
              <input id="create-${field}" data-testid="create-${escapeHtml(field)}" data-create-field="${escapeHtml(field)}" ${FIELDS.slice(0, 3).includes(field) ? 'required' : ''} />
            </div>`,
          ).join('')}
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn" type="button" id="create-cancel">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-create">确认登记</button>
        </div>
      </form>
    </div>`
  modal.classList.remove('hidden')
  $('#create-cancel').addEventListener('click', closeCreate)
  $('#create-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const values: Record<string, string> = {}
    document.querySelectorAll<HTMLInputElement>('[data-create-field]').forEach((input) => {
      values[input.dataset.createField || ''] = input.value.trim()
    })
    const missing = FIELDS.slice(0, 3).filter((f) => !values[f])
    if (missing.length) {
      showAlert(`缺少必填字段：${missing.join('、')}`, 'error')
      return
    }
    const fresh = readEntriesObject()
    const nextRows = [...fresh.quadrat]
    const id = Math.max(0, ...nextRows.map((r) => Number(r.id) || 0)) + 1
    nextRows.push({
      id,
      ...Object.fromEntries(FIELDS.map((f) => [f, values[f] ?? ''])),
      status: STATUSES[0],
      pending: true,
      abnormal: false,
      登记日期: new Date().toISOString().slice(0, 10),
    } as Row)
    writeJsonKey(ENTRIES_KEY, 'quadrat', nextRows)
    entries = readEntriesObject()
    closeCreate()
    showAlert('植被样方已登记（草稿）', 'success')
    renderAll()
  })
}

function openCreate(): void {
  renderCreateModal()
}
function closeCreate(): void {
  const modal = $('#create-modal')
  modal.innerHTML = ''
  modal.classList.add('hidden')
}

function exportCsv(): void {
  const rows = filteredRows()
  const header = ['id', ...FIELDS, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of rows) {
    lines.push([row.id, ...FIELDS.map((f) => row[f] ?? ''), row.status].map(csvCell).join(','))
  }
  const bom = '﻿' // BOM，保证 Excel 正确识别中文 CSV
  const blob = new Blob([`${bom}${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'quadrat.csv'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  showAlert(`已下载植被样方清单 quadrat.csv（${rows.length} 条，状态以资格核对后的台账为准）`, 'success')
}

function handleRowAction(action: string, id: number): void {
  const fresh = readEntriesObject()
  const row = fresh.quadrat.find((r) => Number(r.id) === id)
  if (!row) {
    showAlert(`没有找到编号为 ${id} 的植被样方`, 'error')
    return
  }
  if (action === '确认记录') {
    const plots = currentPlotRows()
    const qual = qualificationOf(row as unknown as Record<string, unknown>, plots as unknown as Record<string, unknown>[])
    if (!qual.eligible) {
      // 关键修复：资格不符时不落盘任何状态变更，工作台 / CSV 都不会写成已确认。
      showAlert(qual.message, 'error')
      entries = readEntriesObject()
      renderAll()
      return
    }
  }
  const target = TARGET[action]
  if (!target) return
  row.status = target
  row.pending = target !== STATUSES[STATUSES.length - 1] && target !== '已确认'
  row.abnormal = NEGATIVE.some((verb) => action.startsWith(verb))
  writeJsonKey(ENTRIES_KEY, 'quadrat', fresh.quadrat)
  entries = readEntriesObject()
  showAlert(`植被样方已${action}，当前状态「${target}」`, 'success')
  renderAll()
}

function renderAll(): void {
  renderAlert()
  renderToolbar()
  renderTable()
  renderDispatchCard()
}

/* 事件委托：表格行按钮 */
document.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const btn = target.closest<HTMLButtonElement>('[data-act="row-action"]')
  if (btn) {
    handleRowAction(btn.dataset.action || '', Number(btn.dataset.id))
    return
  }
  if (target.id === 'export-csv') exportCsv()
  if (target.id === 'open-create') openCreate()
})

document.addEventListener('submit', (event) => {
  if ((event.target as HTMLElement).id === 'filter-form') {
    event.preventDefault()
    const next: Record<string, string> = {}
    document.querySelectorAll<HTMLInputElement>('[data-filter]').forEach((input) => {
      next[input.dataset.filter || ''] = input.value
    })
    filters = next
    renderTable()
  }
})

document.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  if (target.id === 'reset-filters') {
    filters = {}
    renderToolbar()
    renderTable()
  }
})

/* 跨标签：另一标签撤回样地 / 改台账后即时刷新本页资格徽标与列表 */
window.addEventListener('storage', (event) => {
  if (event.key === ENTRIES_KEY || event.key === DISPATCH_KEY) {
    entries = readEntriesObject()
    renderAll()
  }
})
window.addEventListener('focus', () => {
  entries = readEntriesObject()
  renderAll()
})

renderAll()
