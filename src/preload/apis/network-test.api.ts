import { ipcRenderer } from 'electron'
import type { NetworkTestAPI, NetworkProgress } from '@vessel/type/network-test'
export const networkTestAPI: NetworkTestAPI = { networkTest: {
  info: localOnly => ipcRenderer.invoke('network-test:info', localOnly),
  run: (id, kind, target) => ipcRenderer.invoke('network-test:run', id, kind, target),
  cancel: id => ipcRenderer.invoke('network-test:cancel', id),
  onProgress: callback => {
    const listener = (_event: Electron.IpcRendererEvent, value: NetworkProgress) => callback(value)
    ipcRenderer.on('network-test:progress', listener)
    return () => ipcRenderer.removeListener('network-test:progress', listener)
  }
} }
