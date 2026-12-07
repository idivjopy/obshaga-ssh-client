export type AuthKind = "password" | "privateKey";
export interface Profile {
  id: string;
  name: string;
  folderId: string | null;
  host: string;
  port: number;
  username: string;
  auth: AuthKind;
  keyPath: string;
  initialPath: string;
  favorite: boolean;
  secretRef?: string;
}
export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
}
export type ColorScheme = "dark" | "light";
export type Appearance = "graphite" | "midnight" | "oled";
export interface Settings {
  theme: ColorScheme | "system";
  appearance: Appearance;
  fontSize: number;
  commandHints: boolean;
  layout?: {
    sidebarWidth: number;
    fileWidth: number;
    showConnections: boolean;
    showFiles: boolean;
  };
}
export interface Library {
  version: 1;
  profiles: Profile[];
  folders: Folder[];
  settings: Settings;
}
export type SessionState =
  | "connecting"
  | "awaitingTrust"
  | "authenticating"
  | "connected"
  | "disconnected"
  | "failed";
export interface SessionInfo {
  id: string;
  profile: Profile;
  state: SessionState;
  error?: string;
}
export interface Challenge {
  id: string;
  sessionId: string;
  kind: "host" | "auth";
  title: string;
  fields: { label: string; secret: boolean }[];
  fingerprint?: string;
  host?: string;
  changed?: boolean;
  previous?: string;
}
export interface RemoteEntry {
  name: string;
  path: string;
  kind: "directory" | "file" | "symlink";
  size: number;
  mtime: number;
  mode: number;
  uid: number;
  gid: number;
}
export interface RemoteDocument {
  id: string;
  sessionId: string;
  path: string;
  text: string;
  revision: string;
  bom: boolean;
  eol: "LF" | "CRLF";
}
export interface Transfer {
  id: string;
  sessionId: string;
  name: string;
  direction: "upload" | "download";
  bytes: number;
  total: number;
  state: "queued" | "running" | "done" | "failed" | "cancelled";
  error?: string;
}
export type AppEvent =
  | { kind: "session"; session: SessionInfo }
  | { kind: "data"; sessionId: string; data: Uint8Array }
  | { kind: "challenge"; challenge: Challenge }
  | { kind: "challengeClosed"; id: string }
  | { kind: "transfer"; transfer: Transfer };
export interface ProfileInput extends Omit<Profile, "secretRef"> {
  secret?: string;
  remember: boolean;
  forgetSecret?: boolean;
}
export type SaveReply =
  { kind: "saved"; document: RemoteDocument } | { kind: "conflict" };
export interface Api {
  checkForUpdates(): Promise<void>;
  dirtyEditors(dirty: boolean): Promise<void>;
  library(): Promise<Library>;
  saveProfile(input: ProfileInput): Promise<Library>;
  deleteProfile(id: string): Promise<Library>;
  saveFolder(folder: Folder): Promise<Library>;
  deleteFolder(id: string): Promise<Library>;
  settings(settings: Settings): Promise<Library>;
  importProfiles(): Promise<Library>;
  exportProfiles(): Promise<void>;
  chooseKey(): Promise<string | null>;
  forgetHost(profileId: string): Promise<void>;
  connect(input: {
    profileId?: string;
    draft?: ProfileInput;
    secret?: string;
  }): Promise<SessionInfo>;
  disconnect(id: string): Promise<void>;
  reconnect(id: string): Promise<SessionInfo>;
  closeSession(id: string): Promise<void>;
  attach(id: string): Promise<void>;
  write(id: string, data: string): Promise<void>;
  acknowledge(id: string, bytes: number): Promise<void>;
  resize(id: string, cols: number, rows: number): Promise<void>;
  answer(id: string, values: string[]): Promise<void>;
  list(
    id: string,
    path: string,
  ): Promise<{ path: string; entries: RemoteEntry[] }>;
  mkdir(id: string, path: string): Promise<void>;
  createFile(id: string, path: string): Promise<void>;
  rename(id: string, from: string, to: string): Promise<void>;
  remove(id: string, path: string): Promise<void>;
  upload(id: string, path: string): Promise<void>;
  uploadDropped(id: string, path: string, files: File[]): Promise<void>;
  prepareDrag(id: string, path: string): Promise<string>;
  startDrag(token: string): void;
  download(id: string, path: string): Promise<void>;
  cancelTransfer(id: string): Promise<void>;
  openDocument(id: string, path: string): Promise<RemoteDocument>;
  saveDocument(id: string, text: string, revision: string): Promise<SaveReply>;
  closeDocument(id: string): Promise<void>;
  reloadDocument(id: string): Promise<RemoteDocument>;
  saveCopy(id: string, text: string): Promise<void>;
  readClipboard(): Promise<string>;
  writeClipboard(text: string): Promise<void>;
  onEvent(callback: (event: AppEvent) => void): () => void;
}
declare global {
  interface Window {
    ssh: Api;
  }
}
