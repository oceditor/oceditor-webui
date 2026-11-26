export { WorkspaceApp } from './WorkspaceApp'
export { applyTheme, useAppStore } from './app/store'
export {
  BUILTIN_NAV,
  findModTab,
  listNavItems,
  registerModTabs,
  registeredModIds,
  unregisterMod,
  useNavItems,
  type NavItem
} from './ui/registry'
export {
  configureWorkspaceHost,
  getWorkspaceHost,
  type WorkspaceConnection,
  type WorkspaceHost,
  type WorkspaceHostMode
} from './host'
