import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { Api, AppEvent } from "../shared/contracts";
const invoke = <T>(name: string, input?: unknown): Promise<T> =>
  ipcRenderer.invoke(`ssh:${name}`, input);
const api: Api = {
  checkForUpdates: () => invoke("checkForUpdates"),
  dirtyEditors: (dirty) => invoke("dirtyEditors", dirty),
  library: () => invoke("library"),
  saveProfile: (input) => invoke("saveProfile", input),
  deleteProfile: (id) => invoke("deleteProfile", id),
  saveFolder: (input) => invoke("saveFolder", input),
  deleteFolder: (id) => invoke("deleteFolder", id),
  settings: (input) => invoke("settings", input),
  importProfiles: () => invoke("importProfiles"),
  exportProfiles: () => invoke("exportProfiles"),
  chooseKey: () => invoke("chooseKey"),
  forgetHost: (id) => invoke("forgetHost", id),
  connect: (input) => invoke("connect", input),
  disconnect: (id) => invoke("disconnect", id),
  reconnect: (id) => invoke("reconnect", id),
  closeSession: (id) => invoke("closeSession", id),
  attach: (id) => invoke("attach", id),
  write: (id, data) => invoke("write", [id, data]),
  acknowledge: (id, bytes) => invoke("acknowledge", [id, bytes]),
  resize: (id, cols, rows) => invoke("resize", [id, cols, rows]),
  answer: (id, values) => invoke("answer", [id, values]),
  list: (id, path) => invoke("list", [id, path]),
  mkdir: (id, path) => invoke("mkdir", [id, path]),
  createFile: (id, path) => invoke("createFile", [id, path]),
  rename: (id, from, to) => invoke("rename", [id, from, to]),
  remove: (id, path) => invoke("remove", [id, path]),
  upload: (id, path) => invoke("upload", [id, path]),
  uploadDropped: (id, path, files) =>
    invoke("uploadDropped", [id, path, files.map((file) => webUtils.getPathForFile(file))]),
  prepareDrag: (id, path) => invoke("prepareDrag", [id, path]),
  startDrag: (token) => ipcRenderer.send("ssh:startDrag", token),
  download: (id, path) => invoke("download", [id, path]),
  cancelTransfer: (id) => invoke("cancelTransfer", id),
  openDocument: (id, path) => invoke("openDocument", [id, path]),
  saveDocument: (id, text, revision) =>
    invoke("saveDocument", [id, text, revision]),
  closeDocument: (id) => invoke("closeDocument", id),
  reloadDocument: (id) => invoke("reloadDocument", id),
  saveCopy: (id, text) => invoke("saveCopy", [id, text]),
  readClipboard: () => invoke("readClipboard"),
  writeClipboard: (text) => invoke("writeClipboard", text),
  onEvent(callback) {
    const handler = (_event: Electron.IpcRendererEvent, event: AppEvent) =>
      callback(event);
    ipcRenderer.on("ssh:event", handler);
    return () => ipcRenderer.removeListener("ssh:event", handler);
  },
};
contextBridge.exposeInMainWorld("ssh", api);
