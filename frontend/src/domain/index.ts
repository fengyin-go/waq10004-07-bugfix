import * as plot from './plot'
import * as quadrat from './quadrat'
import * as soil from './soil'
import * as watersample from './watersample'
import * as airquality from './airquality'
import * as wildlife from './wildlife'
import * as phenology from './phenology'
import * as canopy from './canopy'
import * as litter from './litter'
import * as root from './root'
import * as insect from './insect'
import * as bird from './bird'
import * as amphibian from './amphibian'
import * as habitat from './habitat'
import * as disturbance from './disturbance'
import * as restoration from './restoration'
import * as carbon from './carbon'
import * as summary from './summary'

const DOMAINS = {
  plot,
  quadrat,
  soil,
  watersample,
  airquality,
  wildlife,
  phenology,
  canopy,
  litter,
  root,
  insect,
  bird,
  amphibian,
  habitat,
  disturbance,
  restoration,
  carbon,
  summary,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

/**
 * 动作落盘前的模块级资格守卫。返回非空字符串表示拒绝（原因可直接展示）。
 * 目前植被样方用它核对登记号对应的真实样地是否已撤回。
 */
export function guardActionFor(
  key: string,
  action: string,
  row: import('@/data/types').EntryRow,
  ctx: { plots: import('@/data/types').EntryRow[] },
): string | null {
  const domain = DOMAINS[key as keyof typeof DOMAINS] as
    | { guardAction?: (action: string, row: import('@/data/types').EntryRow, ctx: { plots: import('@/data/types').EntryRow[] }) => string | null }
    | undefined
  if (!domain?.guardAction) return null
  return domain.guardAction(action, row, ctx)
}
