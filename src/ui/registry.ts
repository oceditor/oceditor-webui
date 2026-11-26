import { useSyncExternalStore } from 'react'
import type { ModTab } from '@oceditor/core'

/** 侧边栏导航项：内置项 + 模组声明项共用同一结构。 */
export interface NavItem {
  path: string
  label: string
  icon: string
  modId?: string
}

export const BUILTIN_NAV: readonly NavItem[] = [
  { path: 'overview', label: '总览', icon: 'home' },
  { path: 'characters', label: '角色', icon: 'users' },
  { path: 'world', label: '世界观', icon: 'globe' },
  { path: 'graph', label: '关系图谱', icon: 'share' },
  { path: 'timeline', label: '时间线', icon: 'clock' },
  { path: 'maps', label: '地图', icon: 'map' },
  { path: 'write', label: '正文写作', icon: 'pen' },
  { path: 'assets', label: '素材库', icon: 'image' },
  { path: 'versions', label: '版本历史', icon: 'history' },
  { path: 'trash', label: '回收站', icon: 'trash' },
  { path: 'settings', label: '工程设置', icon: 'settings' }
]

interface RegisteredMod {
  modId: string
  tabs: ModTab[]
}

const registry = new Map<string, RegisteredMod>()
const listeners = new Set<() => void>()
let snapshot: NavItem[] = [...BUILTIN_NAV]
let version = 0

function rebuild(): void {
  const items: NavItem[] = [...BUILTIN_NAV]
  for (const entry of registry.values()) {
    for (const tab of entry.tabs) {
      if (tab.placement !== 'project') continue
      items.push({
        path: `mod/${entry.modId}/${tab.id}`,
        label: tab.titleKey,
        icon: tab.icon,
        modId: entry.modId
      })
    }
  }
  snapshot = items
  version += 1
  for (const listener of listeners) listener()
}

export function registerModTabs(modId: string, tabs: readonly ModTab[]): void {
  if (tabs.length === 0) {
    registry.delete(modId)
  } else {
    registry.set(modId, { modId, tabs: [...tabs] })
  }
  rebuild()
}

export function unregisterMod(modId: string): void {
  if (registry.delete(modId)) rebuild()
}

export function listNavItems(): NavItem[] {
  return snapshot
}

export function getNavVersion(): number {
  return version
}

export function subscribeNav(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useNavItems(): NavItem[] {
  return useSyncExternalStore(subscribeNav, listNavItems, listNavItems)
}

export function findModTab(modId: string, tabId: string): ModTab | null {
  const entry = registry.get(modId)
  return entry?.tabs.find((tab) => tab.id === tabId) ?? null
}

export function registeredModIds(): string[] {
  return [...registry.keys()]
}
