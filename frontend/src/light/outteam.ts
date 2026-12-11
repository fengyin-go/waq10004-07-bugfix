/**
 * 南坡出队登记（独立登记页）。
 * 南坡领队在此签名后只写入独立的出队台账 `eco-monitor:outteams:v1`，
 * 发放页不会立刻纳入；复查入口重新对账时才找回那一份回执。
 */
import './light.css'
import * as engine from '../eco/engine'
import { ECO } from '../eco/seed-eco'
import type { OutTeamRecord } from '../eco/types'

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderRecords(): void {
  const state = engine.getOutTeamState()
  const slot = document.querySelector<HTMLElement>('#records-slot')!
  if (!state.records.length) {
    slot.innerHTML = '<p class="muted">暂无出队登记。南坡领队签名后会在此独立留痕。</p>'
    return
  }
  slot.innerHTML = `<div class="table-scroll"><table class="data">
    <thead><tr><th>登记编号</th><th>原申请编号</th><th>区段 / 样地</th><th>原样方号 / 版本</th><th>领队签名</th><th>签名时间</th><th>纳入状态</th></tr></thead>
    <tbody>${state.records
      .map(
        (r: OutTeamRecord) => `<tr data-testid="outteam-row-${esc(r.id)}">
          <td class="mono">${esc(r.registerNo)}</td>
          <td class="mono">${esc(r.applicationNo)}</td>
          <td>${esc(r.segment)}<br><span class="muted">${esc(r.plotCode)} · ${esc(r.plotName)}</span></td>
          <td class="mono">${esc(r.quadratNo)}<br>${esc(r.plotVersion)}</td>
          <td><strong data-testid="outteam-leader">${esc(r.leader)}</strong></td>
          <td>${esc(engine.formatAt(r.signedAt))}</td>
          <td><span class="badge ${r.status === '已纳入发放回执' ? 'green' : 'amber'}">${esc(r.status)}</span></td>
        </tr>`,
      )
      .join('')}</tbody></table></div>`
}

function showMessage(text: string, kind: 'error' | 'success' = 'success'): void {
  const slot = document.querySelector<HTMLElement>('#message-slot')!
  slot.innerHTML = `<div class="alert ${kind === 'error' ? 'error' : 'success'}" role="alert" data-testid="outteam-message">${esc(text)}</div>`
}

function init(): void {
  const params = new URLSearchParams(window.location.search)
  const noInput = document.querySelector<HTMLInputElement>('#out-app-no')!
  noInput.value = params.get('no') || ECO.applicationNo
  document.querySelector<HTMLInputElement>('#out-leader')!.value = ECO.southLeader
  renderRecords()

  document.querySelector<HTMLFormElement>('#out-form')!.addEventListener('submit', (event) => {
    event.preventDefault()
    const applicationNo = noInput.value.trim()
    const leader = document.querySelector<HTMLInputElement>('#out-leader')!.value.trim()
    const registerNo = document.querySelector<HTMLInputElement>('#out-register-no')!.value.trim()
    const teamNote = document.querySelector<HTMLTextAreaElement>('#out-note')!.value.trim()
    if (!applicationNo) {
      showMessage('请填写原申请编号', 'error')
      return
    }
    if (!leader) {
      showMessage('南坡领队必须签名（填写姓名）', 'error')
      return
    }
    const result = engine.registerSouthOutTeam({ applicationNo, leader, registerNo: registerNo || undefined, teamNote })
    showMessage(result.message, result.ok ? 'success' : 'error')
    if (result.ok) {
      document.querySelector<HTMLInputElement>('#out-register-no')!.value = ''
      document.querySelector<HTMLTextAreaElement>('#out-note')!.value = ''
      renderRecords()
    }
  })

  window.addEventListener('storage', (event) => {
    if (event.key?.startsWith('eco-monitor:')) renderRecords()
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}
