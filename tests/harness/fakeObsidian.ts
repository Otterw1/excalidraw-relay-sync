import { mock } from "bun:test";
import type { App, TAbstractFile, TFile, TFolder } from "obsidian";
import * as Y from "yjs";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawUpdateScene,
} from "../../src/excalidraw/ExcalidrawApi";
import type { ExcalidrawElementStub } from "../../src/excalidraw/Reconcile";
import type { LogProvisioningVault } from "../../src/relay/LogProvisioning";
import type { RelayTransport } from "../../src/relay/RelayTransport";
import type { Logger } from "../../src/utils/Logger";

export interface FakeNoticeRecord {
  message: string;
  timeout: number | undefined;
}

/**
 * `ExcalidrawBinding` imports `Notice` from "obsidian", but the npm package is
 * type definitions only (`main` is empty). Register a fake before the binding
 * is imported; `loadBindingModule` must be used instead of a static import.
 * Messages are recorded so provisioning tests can assert what the user sees.
 */
export class FakeNotice {
  static readonly records: FakeNoticeRecord[] = [];

  constructor(message: string, timeout?: number) {
    FakeNotice.records.push({ message, timeout });
  }

  static reset(): void {
    FakeNotice.records.length = 0;
  }

  static messages(): string[] {
    return FakeNotice.records.map((record) => record.message);
  }
}

/**
 * RelayLogView extends TextFileView, so the fake module must provide a base
 * class as well as Notice. Registering both here keeps one mock per process.
 */
export class FakeTextFileView {
  data = "";
  file: { path: string } | null = null;
  readonly contentEl = new FakeElement();
  readonly saves: { clear: boolean | undefined; data: string }[] = [];
  saveRequests = 0;

  constructor(_leaf: unknown) {}

  async save(clear?: boolean): Promise<void> {
    this.saves.push({ clear, data: this.data });
  }

  requestSave(): void {
    this.saveRequests += 1;
  }

  async onLoadFile(_file: unknown): Promise<void> {}

  async onUnloadFile(_file: unknown): Promise<void> {
    // Obsidian's TextFileView saves before it unloads a file.
    await this.save(false);
  }

  async onClose(): Promise<void> {}
}

/** Stand-in for Obsidian's `TFile`; `instanceof` checks see this class. */
export class FakeTFile {
  readonly path: string;
  readonly name: string;

  constructor(path: string) {
    this.path = path;
    const slash = path.lastIndexOf("/");
    this.name = slash >= 0 ? path.slice(slash + 1) : path;
  }
}

export class FakeTFolder {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }
}

/** Obsidian strips outer and duplicate slashes; the fake needs the same. */
export function normalizePath(path: string): string {
  const collapsed = path
    .replaceAll("\\", "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return collapsed.length > 0 ? collapsed : "/";
}

mock.module("obsidian", () => ({
  Notice: FakeNotice,
  TextFileView: FakeTextFileView,
  TFile: FakeTFile,
  TFolder: FakeTFolder,
  normalizePath,
}));

export function loadBindingModule(): Promise<
  typeof import("../../src/excalidraw/ExcalidrawBinding")
> {
  return import("../../src/excalidraw/ExcalidrawBinding");
}

export function loadLogViewModule(): Promise<
  typeof import("../../src/relay/RelayLogView")
> {
  return import("../../src/relay/RelayLogView");
}

export function loadProvisioningModule(): Promise<
  typeof import("../../src/relay/LogProvisioning")
> {
  return import("../../src/relay/LogProvisioning");
}

type Listener = (event: Event) => void;

/** Minimal DOM element: the binding only listens, dispatches and checks it. */
export class FakeElement {
  isConnected = true;
  private readonly listeners = new Map<string, Listener[]>();

  addEventListener(type: string, listener: EventListener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: EventListener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }

  dispatch(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(new Event(type));
    }
  }

  empty(): void {}

  addClass(_className: string): void {}

  setText(_text: string): void {}

  createEl(_tag: string, _options?: unknown): FakeElement {
    return new FakeElement();
  }

  createDiv(_options?: unknown): FakeElement {
    return new FakeElement();
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.length ?? 0;
  }
}

interface FakeTimer {
  callback: () => void;
  due: number;
  interval: number | null;
}

/**
 * Virtual clock for the binding's 40 ms sync loop and 600 ms settle window.
 * Time only moves in `tick`, so tests never wait on real timers.
 */
export class FakeWindow {
  private readonly target = new FakeElement();
  private readonly timers = new Map<number, FakeTimer>();
  private nextId = 1;
  private now = 0;

  addEventListener(type: string, listener: EventListener): void {
    this.target.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.target.removeEventListener(type, listener);
  }

  dispatch(type: string): void {
    this.target.dispatch(type);
  }

  listenerCount(type: string): number {
    return this.target.listenerCount(type);
  }

  setTimeout(callback: () => void, delay = 0): number {
    const id = this.nextId++;
    this.timers.set(id, {
      callback,
      due: this.now + Math.max(0, delay),
      interval: null,
    });
    return id;
  }

  clearTimeout(id?: number): void {
    if (typeof id === "number") this.timers.delete(id);
  }

  setInterval(callback: () => void, delay = 1): number {
    const id = this.nextId++;
    const interval = Math.max(1, delay);
    this.timers.set(id, {
      callback,
      due: this.now + interval,
      interval,
    });
    return id;
  }

  clearInterval(id?: number): void {
    this.clearTimeout(id);
  }

  tick(ms: number): void {
    const end = this.now + Math.max(0, ms);
    for (;;) {
      let nextId: number | null = null;
      let nextDue = Number.POSITIVE_INFINITY;
      for (const [id, timer] of this.timers) {
        if (timer.due <= end && timer.due < nextDue) {
          nextDue = timer.due;
          nextId = id;
        }
      }
      if (nextId === null) break;

      const timer = this.timers.get(nextId);
      if (!timer) break;
      this.now = timer.due;
      if (timer.interval === null) {
        this.timers.delete(nextId);
      } else {
        timer.due = this.now + timer.interval;
      }
      timer.callback();
    }
    this.now = end;
  }

  pendingTimerCount(): number {
    return this.timers.size;
  }
}

const globals = globalThis as unknown as { window?: unknown };
let previousWindow: unknown;
let installed = false;

export function installFakeWindow(): FakeWindow {
  if (!installed) {
    previousWindow = globals.window;
    installed = true;
  }
  const window = new FakeWindow();
  globals.window = window;
  return window;
}

export function restoreFakeWindow(): void {
  if (!installed) return;
  globals.window = previousWindow;
  previousWindow = undefined;
  installed = false;
}

export class FakeApi implements ExcalidrawApi {
  elements: ExcalidrawElementStub[] = [];
  appState: ExcalidrawAppState = {};
  readonly scenes: ExcalidrawUpdateScene[] = [];

  getSceneElementsIncludingDeleted(): ExcalidrawElementStub[] {
    return this.elements;
  }

  getAppState(): ExcalidrawAppState {
    return this.appState;
  }

  updateScene(scene: ExcalidrawUpdateScene): void {
    this.scenes.push(scene);
    if (scene.elements) this.elements = scene.elements;
  }
}

export class FakeView {
  readonly contentEl = new FakeElement();
  readonly api = new FakeApi();
  readonly file: { path: string };
  saveCalls = 0;

  constructor(path: string) {
    this.file = { path };
  }

  getViewType(): string {
    return "excalidraw";
  }

  get excalidrawAPI(): FakeApi {
    return this.api;
  }

  save(): Promise<void> {
    this.saveCalls += 1;
    return Promise.resolve();
  }
}

export class FakeApp {
  readonly views: FakeView[] = [];
  readonly workspace = {
    activeLeaf: null as unknown,
    iterateAllLeaves: (callback: (leaf: unknown) => void): void => {
      for (const view of this.views) callback({ view });
    },
  };

  asApp(): App {
    return this as unknown as App;
  }
}

/**
 * In-memory vault for the provisioning seam. Entries are fake `TFile` and
 * `TFolder` instances so the plugin's `instanceof` checks behave as they do
 * against a real vault, and every write is recorded for assertions.
 */
export class FakeVault implements LogProvisioningVault {
  readonly files = new Map<string, FakeTFile>();
  readonly texts = new Map<string, string>();
  readonly folders = new Map<string, FakeTFolder>();
  readonly created: { path: string; data: string }[] = [];
  readonly createdFolders: string[] = [];
  readonly unreadable = new Set<string>();
  /** Called before every lookup, so a test can remove a file mid-flow. */
  onLookup: ((path: string) => void) | null = null;
  createError: Error | null = null;
  folderError: Error | null = null;
  /** The next `createFolder` creates the folder, then rejects like a race. */
  folderErrorOnce: Error | null = null;

  addFile(path: string, text: string): FakeTFile {
    const file = new FakeTFile(path);
    this.files.set(path, file);
    this.texts.set(path, text);
    return file;
  }

  addFolder(path: string): void {
    this.folders.set(path, new FakeTFolder(path));
  }

  removeFile(path: string): void {
    this.files.delete(path);
    this.texts.delete(path);
  }

  getAbstractFileByPath(path: string): TAbstractFile | null {
    this.onLookup?.(path);
    const folder = this.folders.get(path);
    if (folder) return folder as unknown as TFolder;
    const file = this.files.get(path);
    return file ? (file as unknown as TFile) : null;
  }

  cachedRead(file: TFile): Promise<string> {
    const path = (file as unknown as FakeTFile).path;
    const text = this.texts.get(path);
    if (this.unreadable.has(path) || text === undefined) {
      return Promise.reject(new Error(`cannot read "${path}"`));
    }
    return Promise.resolve(text);
  }

  create(path: string, data: string): Promise<TFile> {
    if (this.createError) return Promise.reject(this.createError);
    if (this.files.has(path) || this.folders.has(path)) {
      return Promise.reject(new Error(`"${path}" already exists`));
    }
    this.created.push({ path, data });
    return Promise.resolve(this.addFile(path, data) as unknown as TFile);
  }

  createFolder(path: string): Promise<unknown> {
    if (this.folderError) return Promise.reject(this.folderError);
    this.createdFolders.push(path);
    this.addFolder(path);
    const once = this.folderErrorOnce;
    if (once) {
      this.folderErrorOnce = null;
      return Promise.reject(once);
    }
    return Promise.resolve(undefined);
  }

  getMarkdownFiles(): TFile[] {
    return [...this.files.entries()]
      .filter(([path]) => path.endsWith(".md"))
      .map(([, file]) => file as unknown as TFile);
  }
}

export class FakeTransport {
  readonly docs = new Map<string, { doc: Y.Doc; text: Y.Text }>();
  flushCalls = 0;

  getDoc(path: string): { doc: Y.Doc; text: Y.Text } {
    const existing = this.docs.get(path);
    if (existing) return existing;
    const doc = new Y.Doc();
    const handle = { doc, text: doc.getText("content") };
    this.docs.set(path, handle);
    return handle;
  }

  waitForSync(): Promise<void> {
    return Promise.resolve();
  }

  flushNow(): void {
    this.flushCalls += 1;
  }

  asTransport(): RelayTransport {
    return this as unknown as RelayTransport;
  }
}

export class FakeLogger {
  warn(): void {}

  error(): void {}

  asLogger(): Logger {
    return this as unknown as Logger;
  }
}

export function rectangle(
  id: string,
  version = 1,
): ExcalidrawElementStub {
  return {
    id,
    type: "rectangle",
    version,
    versionNonce: version,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    isDeleted: false,
  };
}

export function elementMap(doc: Y.Doc): Y.Map<string> {
  return doc.getMap<string>("excalidraw_elements");
}
