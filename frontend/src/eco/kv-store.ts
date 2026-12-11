/**
 * 框架无关的 localStorage JSON 仓储。
 * - 每次读取都以 localStorage 现行内容为准（跨标签页不使用陈旧内存快照）；
 * - 写入采用「读出最新对象 -> 改本键 -> 整体写回」，避免两个标签页互相覆盖；
 * - 监听 storage 事件与 focus，供多标签并发场景即时对账。
 * - Node / 测试环境下降级为内存仓储。
 */

export interface KvStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const memory = new Map<string, string>()

function globalStorage(): KvStorage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage: KvStorage }).localStorage
    }
  } catch {
    // 某些沙箱里访问 localStorage 会抛异常，落到内存。
  }
  return null
}

const driver: KvStorage = globalStorage() ?? {
  getItem: (key) => (memory.has(key) ? memory.get(key)! : null),
  setItem: (key, value) => void memory.set(key, value),
  removeItem: (key) => void memory.delete(key),
}

export function hasDomStorage(): boolean {
  return globalStorage() !== null
}

export class JsonStore<T> {
  readonly key: string
  private fallback: () => T
  private cache: T | null = null
  private listeners = new Set<(next: T) => void>()
  private boundStorage: ((event: StorageEvent) => void) | null = null

  constructor(key: string, fallback: T | (() => T)) {
    this.key = key
    this.fallback = typeof fallback === 'function' ? (fallback as () => T) : () => fallback
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.boundStorage = (event: StorageEvent) => {
        if (event.key === this.key) {
          this.cache = null
          const next = this.read()
          this.listeners.forEach((fn) => fn(next))
        }
      }
      window.addEventListener('storage', this.boundStorage)
      window.addEventListener('focus', () => {
        this.cache = null
        const next = this.read()
        this.listeners.forEach((fn) => fn(next))
      })
    }
  }

  /** 读取当前状态；首次访问且存储为空时播种 fallback。 */
  read(): T {
    if (this.cache) return this.cache
    const raw = driver.getItem(this.key)
    if (!raw) {
      const seeded = this.fallback()
      this.write(seeded)
      return seeded
    }
    try {
      const parsed = JSON.parse(raw) as T
      this.cache = parsed
      return parsed
    } catch {
      const seeded = this.fallback()
      this.write(seeded)
      return seeded
    }
  }

  /** 同步落盘并更新缓存 / 通知本页订阅者。 */
  write(next: T): T {
    this.cache = next
    driver.setItem(this.key, JSON.stringify(next))
    this.listeners.forEach((fn) => fn(next))
    return next
  }

  update(mutator: (draft: T) => T | void): T {
    const current = this.read()
    const draft: T = structuredCloneSafe(current)
    const result = mutator(draft)
    const next = (result ?? draft) as T
    return this.write(next)
  }

  subscribe(fn: (next: T) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** 测试 / 重置用：清掉缓存与存储，下一次 read 重新播种。 */
  reset(): T {
    driver.removeItem(this.key)
    this.cache = null
    const seeded = this.fallback()
    return this.write(seeded)
  }
}

function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

/** 直接读取 `eco-monitor:entries` 这类「多模块共用对象」的某个键，始终拿最新落盘值。 */
export function readJsonKey<T>(storageKey: string, key: string, fallback: T): T {
  const raw = driver.getItem(storageKey)
  if (!raw) return fallback
  try {
    const obj = JSON.parse(raw) as Record<string, T>
    return (obj[key] ?? fallback) as T
  } catch {
    return fallback
  }
}

/** 对多模块共用对象做「读最新 -> 改一个键 -> 写回」，杜绝跨标签覆盖。 */
export function writeJsonKey(storageKey: string, key: string, value: unknown): void {
  let obj: Record<string, unknown> = {}
  const raw = driver.getItem(storageKey)
  if (raw) {
    try {
      obj = JSON.parse(raw) as Record<string, unknown>
    } catch {
      obj = {}
    }
  }
  obj[key] = value
  driver.setItem(storageKey, JSON.stringify(obj))
}

export const ENTRIES_KEY = 'eco-monitor:entries'
export const DISPATCH_KEY = 'eco-monitor:dispatch:v1'
export const OUTTEAM_KEY = 'eco-monitor:outteams:v1'
