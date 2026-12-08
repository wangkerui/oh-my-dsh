/** Localized startup-page copy and its one workspace entry action. */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type WelcomeApi } from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const api: WelcomeApi = {
  ...resolveDesktopLocale(locale),
  enterWorkspace: () => ipcRenderer.invoke(WELCOME_IPC.enter) as Promise<void>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
