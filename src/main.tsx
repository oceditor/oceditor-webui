import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WorkspaceApp, configureWorkspaceHost, useAppStore } from '@oceditor/workspace'
import '@oceditor/workspace/styles/tokens.css'
import '@oceditor/workspace/styles/globals.css'
import { browserHost } from './host'

configureWorkspaceHost(browserHost)
void useAppStore.getState().bootstrap()

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

createRoot(container).render(
  <StrictMode>
    <WorkspaceApp />
  </StrictMode>
)
