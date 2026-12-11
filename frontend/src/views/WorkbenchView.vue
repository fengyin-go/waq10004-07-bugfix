<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div v-if="errorMessage" class="alert-error" role="alert" data-testid="action-error">
      {{ errorMessage }}
    </div>

    <div v-if="moduleKey === 'quadrat'" class="review-entry-banner" data-testid="review-entry-banner">
      <div class="review-entry-text">
        <strong>样方发放单 · 复查交付入口</strong>
        <span>确认记录按「登记号对应的真实样地」核资格：ECO-P-17 已撤回时 ECO-P-17-Q1 不得确认，同名南坡地块 ECO-P-18 不能替代。复查组可凭发放单签收、按原申请编号实领北坡补验、回交证明并对账南坡出队。</span>
      </div>
      <div class="page-actions review-entry-actions">
        <a class="btn primary" data-testid="open-light-quadrat" href="/quadrat.html">植被样方轻量确认台</a>
        <button class="btn" type="button" data-testid="vue-claim-dispatch" @click="claimDispatchOrder">
          签收/领取原发放单
        </button>
        <a class="btn" data-testid="open-review-entry" href="/review.html">样方发放复查入口</a>
        <a class="btn" data-testid="open-outteam-entry" href="/outteam.html">南坡出队登记</a>
      </div>
    </div>
    <p v-if="dispatchNotice" class="dispatch-notice" :class="dispatchOk ? 'ok' : 'bad'" data-testid="vue-dispatch-notice">
      {{ dispatchNotice }}
    </p>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>
            <div>{{ row.status }}</div>
            <div
              v-if="qualificationMap[String(row.id)]"
              class="qual-badge"
              :class="qualificationMap[String(row.id)].eligible ? 'qual-ok' : qualificationMap[String(row.id)].match === 'none' ? 'qual-unknown' : 'qual-bad'"
              :data-testid="`qual-${row.id}`"
              :title="qualificationMap[String(row.id)].message"
            >
              {{ qualificationMap[String(row.id)].eligible ? '样地资格合格' : qualificationMap[String(row.id)].match === 'none' ? '未匹配登记样地' : '资格失效·关联样地已撤回/未确认' }}
            </div>
          </td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { qualificationOf, type Qualification } from '@/eco/qualification'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const plotRows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
// 植被样方：每行按登记号精确解析真实样地，给出资格徽标（同名旁地不替代）。
const qualificationMap = computed<Record<string, Qualification>>(() => {
  if (props.moduleKey !== 'quadrat') return {}
  const map: Record<string, Qualification> = {}
  for (const row of rows.value) {
    map[String(row.id)] = qualificationOf(row as Record<string, unknown>, plotRows.value as Record<string, unknown>[])
  }
  return map
})
// Vue 样方页也提供「签收 / 领取原发放单」的并发入口；工作流引擎按需动态加载。
const dispatchNotice = ref('')
const dispatchOk = ref(true)
const claimingDispatch = ref(false)

async function claimDispatchOrder() {
  if (claimingDispatch.value) return
  claimingDispatch.value = true
  dispatchNotice.value = ''
  try {
    const [{ signOrder }, { ECO }] = await Promise.all([
      import('@/eco/engine'),
      import('@/eco/seed-eco'),
    ])
    const result = signOrder(ECO.applicationNo)
    dispatchOk.value = result.ok
    dispatchNotice.value = result.message
  } catch (error) {
    dispatchOk.value = false
    dispatchNotice.value = error instanceof Error ? error.message : '领取原发放单失败'
  } finally {
    claimingDispatch.value = false
  }
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (props.moduleKey === 'quadrat') {
      plotRows.value = listEntries('plot').items
    }
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

function onStorageChange(event: StorageEvent) {
  if (event.key === 'eco-monitor:entries') void reload()
}

onMounted(() => {
  void reload()
  window.addEventListener('storage', onStorageChange)
})
onUnmounted(() => {
  window.removeEventListener('storage', onStorageChange)
})
</script>
