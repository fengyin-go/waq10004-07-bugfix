// Vitest node 环境下的内存 localStorage 垫片，让框架无关的 eco 仓储可以在单测中落盘。
class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value))
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  clear(): void {
    this.map.clear()
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }
  get length(): number {
    return this.map.size
  }
}

const g = globalThis as unknown as { localStorage?: Storage }
if (!g.localStorage) {
  g.localStorage = new MemoryStorage() as unknown as Storage
}
