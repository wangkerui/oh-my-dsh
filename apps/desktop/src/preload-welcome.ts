/** Localized welcome copy and its one completion action. */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type WelcomeApi } from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const api: WelcomeApi = {
  ...resolveDesktopLocale(locale),
  completeWelcome: () => ipcRenderer.invoke(WELCOME_IPC.complete) as Promise<void>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
