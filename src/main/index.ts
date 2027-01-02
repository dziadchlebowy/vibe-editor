import { readTiles } from './core/tripRoute.ts';
import { listScenery, sceneryDefs } from './core/scenery.ts';
import { listUnderlays } from './core/underlay.ts';
import { rotatePreview } from './core/rotatePreview.ts';
import { rotateArea, type RotateReq } from './core/rotateArea.ts';
import { clearUndo } from './core/undo.ts';
import { readMeta, type MapMeta } from './core/exportMeta.ts';
import { exportMap } from './core/exportMap.ts';
import { listObjects, newObject, saveObject } from './core/vibeObject.ts';
import type { VibeObjectReq } from '../shared/vibeObject.ts';
import { gridWarp } from './core/gridWarp.ts';
import { readArcs, sectionReport } from './core/streetSection.ts';
import { readBackground, writeBackground } from './core/background.ts';
import type { Background, BackgroundInfo } from '../shared/background.ts';
import { addRecent, gitOrigin, listRecent, readProject, writeProject } from './core/project.ts';
import { loadVibeGrid, saveVibeGrid } from './core/vibeGrid.ts';
import type { VibeGridData } from '../shared/vibeGrid.ts';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell } from 'electron';
import { exec, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ConsoleLine,
  InspectResult,
  LineFile,
  OkResult,
  LinkEndRef,
  NewSplineReq,
  SplinePointRef,
  TextureImage,
  RouteSegment,
  StationEdits,
  RunState,
  SaveRequest,
  Settings,
  TaskInput,
  TripFile,
} from '../shared/types.ts';
import { ClaudeRunner } from './core/claude.ts';
import { parseChatUrl, sendPromptToClaudeApp } from './core/claudeFree.ts';
import type { Emit } from './core/emit.ts';
import { findMapFolders, writeMapInfo } from './core/globalCfg.ts';
import { applyFailed, clearFailed, writeLastRun } from './core/failed.ts';
import { GitRunner, listVersions, restoreVersion, setupRepo, syncToRemote } from './core/git.ts';
import { assetsDir, buildMapIndex, loadMapIndex, safeJoin, toCatalog, toOverview } from './core/mapIndex.ts';
import { parseSliProfile } from '../shared/sli.ts';
import { decodeCfg } from './core/globalCfg.ts';
import { averageColor, decodeImage, downscale, resolveTexture, type RgbaImage } from './core/texture.ts';
import { loadTimetable, saveLine, saveTrip } from './core/timetable.ts';
import { createLink, pickLinkNode, planLink } from './core/pathLink.ts';
import { redoLast, undoLast, undoState } from './core/undo.ts';
import { alignSplines, applySplineEdit, checkSplines, createSpline, deleteSplines, pickSplinePointsInBox, loadEditSplines, pickSplinePoints, refreshSplinesIndex } from './core/splineEdit.ts';
import { hoverTrack, loadTripRoute, saveTripRoute } from './core/tripRoute.ts';
import { loadMapSplines } from './core/mapSplines.ts';
import { loadObjPaths } from './core/mapObjPaths.ts';
import { loadMapStops, saveStopParams, updateStopsCache } from './core/mapStops.ts';
import { ensureSliGuide } from './core/sliGuide.ts';
import { buildPrompt, writePromptFile } from './core/promptBuilder.ts';
import { loadSettings, needsRepoSetup, saveSettings, targetBranch, vibeDir } from './core/settings.ts';
import { TaskStore } from './core/tasks.ts';

const MAX_CONSOLE_LINES = 5000;

let win: BrowserWindow | null = null;
let settings: Settings;
let runner: ClaudeRunner;
let saving = false;
let indexing = false;

const consoleBuffer: ConsoleLine[] = [];

const emit: Emit = (source, text) => {
  for (const raw of text.split(/\r?\n|\r/)) {
    if (!raw.trim()) continue;
    const line: ConsoleLine = { ts: Date.now(), source, text: raw };
    consoleBuffer.push(line);
    if (consoleBuffer.length > MAX_CONSOLE_LINES) consoleBuffer.shift();
    win?.webContents.send('console:line', line);
  }
};

const settingsFile = (): string => path.join(app.getPath('userData'), 'settings.json');
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const fail = (error: string): OkResult => ({ ok: false, error });

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function taskStore(): TaskStore | null {
  return settings.workDir ? new TaskStore(path.join(vibeDir(settings.workDir), 'tasks.json')) : null;
}

function currentMap() {
  return findMapFolders(settings.workDir).find((m) => m.folder === settings.mapFolder);
}

// --- indeks mapy -------------------------------------------------------------

/** Wczytuje kafle mapy, zbiera ścieżki assetów i kopiuje je z OMSI do _vibe/assets. */
async function runIndex(): Promise<OkResult> {
  if (indexing) return fail('Indeksowanie mapy już trwa.');
  if (!settings.configured || !settings.workDir || !settings.mapFolder) {
    return fail('Najpierw skonfiguruj folder roboczy.');
  }
  indexing = true;
  win?.webContents.send('map:changed');
  try {
    await buildMapIndex({
      workDir: settings.workDir,
      mapFolder: settings.mapFolder,
      omsiDir: settings.omsiDir,
      emit,
    });
    return { ok: true };
  } catch (e) {
    emit('app', `Błąd indeksowania mapy: ${errMsg(e)}`);
    return fail(errMsg(e));
  } finally {
    indexing = false;
    win?.webContents.send('map:changed');
  }
}

// --- konfiguracja ----------------------------------------------------------

function inspectWorkDir(dir: string): InspectResult {
  if (!isDir(dir)) return { ok: false, error: 'Wybrany folder nie istnieje.', maps: [] };
  const maps = findMapFolders(dir);
  if (maps.length === 0) {
    return {
      ok: false,
      error:
        'W tym folderze nie znaleziono folderu mapy OMSI (brak podfolderu z plikiem global.cfg zawierającym znaczniki [name], [friendlyname] i [description]).',
      maps: [],
    };
  }
  return {
    ok: true,
    maps: maps.map(({ folder, name, friendlyname, description }) => ({ folder, name, friendlyname, description })),
  };
}

let projectOpen = false;
const recentFile = (): string => path.join(app.getPath('userData'), 'recent-projects.json');

function showMainSize(): void {
  if (!win || projectOpen) return;
  win.setMinimumSize(820, 560);
  win.setSize(1100, 760);
  win.center();
}

/** Przełącza projekt bez dotykania repo; podpinanie repo robi dopiero zatwierdzenie Ustawień. */
async function openProject(dir?: string): Promise<OkResult> {
  if (saving || indexing || runner.state.status !== 'idle') return fail('Poczekaj, aż skończy się bieżąca operacja.');
  if (!dir) {
    const r = await dialog.showOpenDialog({ title: 'Otwórz projekt', properties: ['openDirectory'] });
    if (r.canceled) return { ok: true };
    dir = r.filePaths[0];
  }
  const seen = inspectWorkDir(dir);
  if (!seen.ok) return fail(seen.error ?? 'To nie jest folder projektu.');
  const vep = readProject(dir);
  const maps = findMapFolders(dir);
  const map = maps.find((m) => m.folder === vep.mapFolder) ?? (maps.length === 1 ? maps[0] : undefined);
  const remoteUrl = gitOrigin(dir) || vep.remoteUrl || '';
  const ready = !!map && !!gitOrigin(dir) && !!settings.omsiDir;
  settings = { ...settings, workDir: dir, mapFolder: map?.folder ?? '', remoteUrl, workOnMain: vep.workOnMain ?? false, configured: ready };
  clearUndo();
  showMainSize();
  projectOpen = true;
  if (ready) {
    saveSettings(settingsFile(), settings);
    writeProject(dir, settings);
    addRecent(recentFile(), dir, map.folder);
    if (!loadMapIndex(dir)) void runIndex();
  }
  win?.webContents.reload(); // świeży interfejs dla nowego projektu
  return { ok: true };
}

async function saveAll(req: SaveRequest): Promise<OkResult> {
  if (saving) return fail('Trwa zapisywanie ustawień.');
  if (runner.state.status !== 'idle') return fail('Nie można zmieniać ustawień, gdy Claude pracuje. Zatrzymaj prompt.');

  const remoteUrl = req.remoteUrl.trim();
  if (!isDir(req.omsiDir)) return fail('Wskaż istniejący folder z grą OMSI.');
  if (!isDir(req.workDir)) return fail('Wskaż istniejący folder roboczy.');
  const maps = findMapFolders(req.workDir);
  const map = maps.find((m) => m.folder === req.mapFolder) ?? (maps.length === 1 ? maps[0] : undefined);
  if (!map) return fail('W folderze roboczym nie ma wybranej mapy (global.cfg).');
  if (!req.name.trim() || !req.friendlyname.trim()) return fail('Pola „nazwa” i „friendlyname” nie mogą być puste.');
  if (!/^(https?:\/\/|git@|ssh:\/\/)/i.test(remoteUrl)) {
    return fail('Podaj link do repozytorium na GitHubie (np. https://github.com/użytkownik/repo.git).');
  }

  const claudeMode = req.claudeMode === 'free' ? 'free' : 'code';
  const claudeChatUrl = req.claudeChatUrl.trim();
  if (claudeMode === 'free' && !parseChatUrl(claudeChatUrl)) {
    return fail('Claude Free: podaj link do czatu w formacie https://claude.ai/chat/<ID czatu>.');
  }

  saving = true;
  try {
    if (!['omsi.exe'].some((f) => fs.existsSync(path.join(req.omsiDir, f)))) {
      emit('app', 'Uwaga: w folderze OMSI nie znaleziono Omsi.exe — upewnij się, że to właściwy folder.');
    }
    const changed = writeMapInfo(map.cfgPath, {
      name: req.name,
      friendlyname: req.friendlyname,
      description: req.description,
    });
    if (changed) emit('app', `Zaktualizowano ${path.join(map.folder, 'global.cfg')}.`);

    writeProject(req.workDir, { mapFolder: map.folder, remoteUrl, workOnMain: req.workOnMain });
    addRecent(recentFile(), req.workDir, map.folder);
    const prev = settings;
    const next = { workDir: req.workDir, remoteUrl, workOnMain: req.workOnMain };
    if (needsRepoSetup(prev, next, fs.existsSync(path.join(req.workDir, '.git')))) {
      emit('app', 'Podpinanie folderu roboczego pod repozytorium…');
      await setupRepo(new GitRunner(req.workDir, emit), {
        workDir: req.workDir,
        remoteUrl,
        branch: targetBranch(req),
      });
    } else if (changed) {
      // Repo już podpięte, zmienił się tylko global.cfg: sam commit i push, bez ponownego łączenia.
      emit('app', 'Wypychanie zmian w global.cfg do repozytorium…');
      await syncToRemote(new GitRunner(req.workDir, emit), {
        branch: targetBranch(req),
        remoteUrl,
        message: 'VibeEditor: zmiana danych mapy w global.cfg',
      });
    }

    const attachedNew =
      prev.workDir !== req.workDir ||
      prev.mapFolder !== map.folder ||
      prev.omsiDir !== req.omsiDir ||
      !loadMapIndex(req.workDir);

    settings = {
      omsiDir: req.omsiDir,
      workDir: req.workDir,
      mapFolder: map.folder,
      remoteUrl,
      workOnMain: req.workOnMain,
      claudeMode,
      claudePath: req.claudePath.trim(),
      claudeChatUrl,
      claudeAutoSend: req.claudeAutoSend,
      splineMaxWidth: Number.isFinite(req.splineMaxWidth) && req.splineMaxWidth > 0 ? req.splineMaxWidth : 0,
      configured: true,
    };
    saveSettings(settingsFile(), settings);
    emit('app', 'Konfiguracja zapisana.');
    win?.webContents.send('tasks:changed');
    if (attachedNew) void runIndex();
    return { ok: true };
  } catch (e) {
    emit('app', `Błąd konfiguracji: ${errMsg(e)}`);
    return fail(errMsg(e));
  } finally {
    saving = false;
  }
}

// --- Claude ----------------------------------------------------------------

function claudeCommand(claudePath: string): string {
  return claudePath.trim() || 'claude';
}

function checkClaude(claudePath: string): Promise<OkResult & { version?: string }> {
  return new Promise((resolve) => {
    exec(`"${claudeCommand(claudePath)}" --version`, { windowsHide: true, timeout: 15000 }, (error, stdout) => {
      if (error) {
        resolve({ ok: false, error: 'Nie znaleziono Claude Code (polecenie „claude”). Zainstaluj go lub podaj ścieżkę.' });
      } else {
        resolve({ ok: true, version: stdout.trim() });
      }
    });
  });
}

function openClaudeLogin(claudePath: string): void {
  const cmd = claudeCommand(claudePath);
  if (process.platform === 'win32') {
    // Widoczne okno terminala: tam użytkownik loguje się komendą /login.
    spawn('cmd.exe', ['/c', 'start', '"VibeEditor"', 'cmd', '/k', `"${cmd}"`], {
      windowsVerbatimArguments: true,
      detached: true,
      stdio: 'ignore',
    }).unref();
    emit('app', 'Otwarto terminal Claude. Jeśli nie jesteś zalogowany, wpisz w nim /login.');
  } else {
    emit('app', `Zaloguj się w terminalu poleceniem: ${cmd} (a w nim /login).`);
  }
}

/** Wczytuje _vibe/failed.ve (jeśli jest) i przenosi wskazane zadania do „Odrzuconych”. */
function applyFailedNow(stableMs: number): void {
  const store = taskStore();
  if (!store || !settings.workDir) return;
  try {
    if (applyFailed(vibeDir(settings.workDir), store, emit, { stableMs }) !== null) {
      win?.webContents.send('tasks:changed');
    }
  } catch (e) {
    emit('app', `Błąd odczytu failed.ve: ${errMsg(e)}`);
  }
}

// --- okno i IPC ------------------------------------------------------------

function createWindow(): void {
  win = new BrowserWindow({
    width: 560,
    height: 440,
    minWidth: 480,
    minHeight: 380,
    backgroundColor: '#ece9d8',
    title: 'VibeEditor',
    icon: path.join(__dirname, '..', 'renderer', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    frame: false, // pasek tytułu rysuje interfejs (motyw Windows XP)
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('maximize', () => win?.webContents.send('win:state', true));
  win.on('unmaximize', () => win?.webContents.send('win:state', false));
  win.on('closed', () => {
    win = null;
  });
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('dialog:pickFolder', async (_e, title: string) => {
    const opts = { title, properties: ['openDirectory' as const] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('project:state', () => {
    const recent = listRecent(recentFile());
    // dotychczasowa konfiguracja (sprzed plików .vep) też ma być na liście
    if (!recent.length && settings.configured && isDir(settings.workDir)) recent.push({ dir: settings.workDir, name: settings.mapFolder });
    return { open: projectOpen, recent };
  });
  ipcMain.handle('project:open', (_e, dir?: string) => openProject(dir));
  ipcMain.handle('project:close', () => {
    if (saving || indexing || runner.state.status !== 'idle') return;
    projectOpen = false;
    win?.setMinimumSize(480, 380);
    win?.unmaximize();
    win?.setSize(560, 440);
    win?.center();
    win?.webContents.reload();
  });
  ipcMain.handle('work:inspect', (_e, dir: string) => inspectWorkDir(dir));
  ipcMain.handle('settings:save', (_e, req: SaveRequest) => saveAll(req));

  ipcMain.handle('claude:check', (_e, p: string) => checkClaude(p));
  ipcMain.handle('claude:openLogin', (_e, p: string) => openClaudeLogin(p));

  ipcMain.handle('tasks:list', () => taskStore()?.list() ?? []);
  ipcMain.handle('tasks:add', (_e, input: TaskInput): OkResult => {
    const s = taskStore();
    if (!s) return fail('Najpierw skonfiguruj folder roboczy.');
    try {
      s.add(input);
      return { ok: true };
    } catch (e) {
      return fail(errMsg(e));
    }
  });
  ipcMain.handle('tasks:update', (_e, id: string, input: TaskInput): OkResult => {
    try {
      taskStore()?.update(id, input);
      return { ok: true };
    } catch (e) {
      return fail(errMsg(e));
    }
  });
  ipcMain.handle('tasks:delete', (_e, id: string) => taskStore()?.remove(id));
  ipcMain.handle('tasks:resolve', (_e, id: string) => taskStore()?.resolve(id));
  ipcMain.handle('tasks:restore', (_e, id: string) => taskStore()?.restore(id));
  ipcMain.handle('tasks:setChecked', (_e, id: string, checked: boolean) => taskStore()?.setChecked(id, checked));

  ipcMain.handle('run:start', (_e, ids: string[]): OkResult => {
    const store = taskStore();
    if (!store) return fail('Najpierw skonfiguruj folder roboczy.');
    if (indexing) return fail('Trwa indeksowanie mapy i kopiowanie assetów — poczekaj na zakończenie.');
    const tasks = store.list().filter((t) => t.status === 'active' && ids.includes(t.id));
    if (tasks.length === 0) return fail('Zaznacz co najmniej jedno zadanie.');
    const free = settings.claudeMode === 'free';
    if (free && !parseChatUrl(settings.claudeChatUrl)) {
      return fail('Claude Free: w ustawieniach podaj link do czatu (https://claude.ai/chat/<ID czatu>).');
    }

    const taskIds = tasks.map((t) => t.id);
    const branch = targetBranch(settings);
    const vibe = vibeDir(settings.workDir);
    const text = buildPrompt(tasks, {
      mapName: currentMap()?.name ?? settings.mapFolder,
      mapFolder: settings.mapFolder,
      repoUrl: settings.remoteUrl,
      branch,
      hasAssets: fs.existsSync(assetsDir(settings.workDir)),
    });

    // Przed każdym uruchomieniem folder roboczy musi być w aktualnej wersji wypchnięty do repo.
    const prepare = async (): Promise<void> => {
      ensureSliGuide(settings.workDir);
      emit('app', `Sprawdzam, czy folder roboczy jest wypchnięty do repozytorium (gałąź ${branch})…`);
      const r = await syncToRemote(new GitRunner(settings.workDir, emit), { branch, remoteUrl: settings.remoteUrl });
      emit('app', r.committed ? `Wypchnięto aktualne zmiany (${r.commit.slice(0, 7)}).` : `Repozytorium jest aktualne (${r.commit.slice(0, 7)}).`);
      fs.mkdirSync(path.join(vibe, 'inspirations'), { recursive: true });
      clearFailed(vibe);
      writeLastRun(vibe, taskIds);
      emit('app', `Zapisano prompt: ${writePromptFile(vibe, text)}`);
    };

    try {
      if (free) {
        // Nie czekamy na wynik: stan („W toku…”, błąd) idzie do UI przez run:state.
        void runner
          .runExternal(taskIds, async (signal) => {
            await prepare();
            if (signal.aborted) throw new Error('Zatrzymano.');
            await sendPromptToClaudeApp({
              chatUrl: settings.claudeChatUrl,
              prompt: text,
              autoSend: settings.claudeAutoSend,
              writeClipboard: (t) => clipboard.writeText(t),
              openLink: (url) => shell.openExternal(url),
              emit,
              signal,
            });
          })
          .catch((e: unknown) => emit('app', errMsg(e)));
      } else {
        runner.start(text, taskIds, prepare);
      }
      return { ok: true };
    } catch (e) {
      return fail(errMsg(e));
    }
  });
  ipcMain.handle('run:stop', () => runner.stop());
  ipcMain.handle('run:resume', (): OkResult => {
    try {
      runner.resume();
      return { ok: true };
    } catch (e) {
      return fail(errMsg(e));
    }
  });
  ipcMain.handle('run:state', () => runner.state);

  ipcMain.handle('map:overview', () => {
    const idx = settings.workDir ? loadMapIndex(settings.workDir) : null;
    return idx && idx.mapFolder === settings.mapFolder ? toOverview(idx) : null;
  });
  ipcMain.handle('map:reindex', () => runIndex());
  ipcMain.handle('map:indexing', () => indexing);
  ipcMain.handle('map:catalog', () => {
    const idx = settings.workDir ? loadMapIndex(settings.workDir) : null;
    return idx && idx.mapFolder === settings.mapFolder ? toCatalog(idx) : { roads: [], objects: [] };
  });

  const mapDir = (): string | null =>
    settings.workDir && settings.mapFolder ? path.join(settings.workDir, settings.mapFolder) : null;
  ipcMain.handle('grid:load', () => {
    const d = mapDir();
    if (!d) return { ok: false, error: 'Brak folderu mapy.' };
    try {
      return { ok: true, dir: d, data: loadVibeGrid(d) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  ipcMain.handle('grid:save', (_e, dir: string, data: VibeGridData): OkResult => {
    if (dir !== mapDir()) return { ok: false, error: 'Zmieniono mapę — otwórz tryb ponownie.' };
    try {
      saveVibeGrid(dir, data);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  ipcMain.handle('grid:move', async (_e, dir: string, data: VibeGridData, radius: number, dryRun: boolean) => {
    const fail = (error: string) => ({ ok: false, error, objects: 0, splines: 0, moved: 0, warnings: [] as string[] });
    if (dir !== mapDir()) return fail('Zmieniono mapę — otwórz tryb ponownie.');
    if (!(radius > 0)) return fail('Promień musi być dodatni.');
    try {
      const before = loadVibeGrid(dir), arcs = readArcs(dir);
      const warp = gridWarp(before, data, radius, arcs);
      const readSli = (rel: string): string | null => {
        const parts = rel.split(/[\\/]/).filter((p) => p && p !== '..');
        for (const root of [assetsDir(settings.workDir), settings.omsiDir].filter(Boolean)) {
          const full = path.join(root, ...parts);
          if (fs.existsSync(full)) return decodeCfg(fs.readFileSync(full)).text;
        }
        return null;
      };
      const r = await rotateArea(dir, { poly: [], angle: 0, dx: 0, dy: 0, dryRun, addTiles: true }, undefined, warp, readSli);
      if (r.ok) r.warnings.unshift(...sectionReport(before, data, arcs, radius));
      if (r.ok && !dryRun) {
        // stara siatka trafia do tej samej kopii co kafle
        const grid = path.join(dir, 'VibeGrid');
        if (r.backup && fs.existsSync(grid)) fs.cpSync(grid, path.join(r.backup, 'VibeGrid'), { recursive: true });
        saveVibeGrid(dir, data);
        clearUndo();
        afterSplineWrite(dir, (readTiles(dir) ?? []).map((_t, i) => i));
      }
      return r;
    } catch (e) {
      return fail((e as Error).message);
    }
  });
  /** Po zapisie splinów do kafli: odśwież indeks splinów tych kafli i powiadom interfejs (zmiany widać bez przeskanowania mapy). */
  const afterSplineWrite = (d: string, tiles: number[]): void => {
    if (!settings.workDir) return;
    refreshSplinesIndex(settings.workDir, d, tiles);
    win?.webContents.send('map:changed');
  };
  ipcMain.handle('tt:load', () => {
    const d = mapDir();
    return d ? loadTimetable(d) : { lines: [], trips: [] };
  });
  ipcMain.handle('tt:route', (_e, tripFile: string) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { trip: '', lines: [], stops: [], entries: 0, unresolved: 0, missingStops: [], error: 'Brak skonfigurowanej mapy.' };
    return loadTripRoute(settings.workDir, d, tripFile);
  });
  ipcMain.handle('tt:hover', (_e, x: number, y: number, maxDistM: number, fromLine: number[] | null) => {
    const d = mapDir();
    if (!d || !settings.workDir || ![x, y, maxDistM].every(Number.isFinite)) return { target: null, chain: [] };
    return hoverTrack(settings.workDir, d, x, y, maxDistM, Array.isArray(fromLine) ? fromLine : null);
  });
  ipcMain.handle('link:node', (_e, x: number, y: number, maxDistM: number) => {
    const d = mapDir();
    if (!d || !settings.workDir || ![x, y, maxDistM].every(Number.isFinite)) return null;
    return pickLinkNode(settings.workDir, d, x, y, maxDistM);
  });
  ipcMain.handle('link:plan', (_e, a: LinkEndRef, b: LinkEndRef) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { from: null, to: null, preview: [], length: 0, dz: 0, splines: [], suggestReverse: false, warnings: [], error: 'Brak skonfigurowanej mapy.' };
    return planLink(settings.workDir, d, a, b);
  });
  ipcMain.handle('link:create', (_e, a: LinkEndRef, b: LinkEndRef, reverse: boolean) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = createLink(settings.workDir, d, a, b, !!reverse);
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  });
  const vibe = (fn: () => void) => {
    try {
      fn();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  };
  ipcMain.handle('vo:new', (_e, sub: string, name: string) => vibe(() => newObject(settings.omsiDir, sub, name)));
  ipcMain.handle('vo:save', (_e, sub: string, req: VibeObjectReq) => {
    let ref: { tile: number; id: string } | undefined;
    const r = vibe(() => {
    const d = mapDir();
    if (!d) throw new Error('Brak skonfigurowanej mapy.');
    ref = saveObject(settings.omsiDir, d, sub, req);
    afterSplineWrite(d, [...new Set([ref.tile, req.edit?.tile ?? ref.tile])]);
  });
    return { ...r, ref };
  });
  let underFiles = new Set<string>(); // wynik ostatniego listowania
  ipcMain.handle('under:list', (_e, dir: string) => {
    const d = mapDir();
    const list = d ? listUnderlays(settings.omsiDir, d, dir) : [];
    underFiles = new Set(list.map((u) => u.file));
    return list;
  });
  // tylko pliki z listy podkładów
  ipcMain.handle('under:read', (_e, file: string) => (underFiles.has(file) ? fs.promises.readFile(file) : null));
  ipcMain.handle('under:pick', async () => (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0] ?? '');
  const bgInfo = (dir: string, bg: Background): BackgroundInfo => {
    const full = bg.file ? path.resolve(dir, bg.file) : '';
    const found = !!full && fs.existsSync(full);
    if (found) underFiles.add(full);
    return { dir, bg, path: found ? full : '', tiles: (readTiles(dir) ?? []).map((t) => [t.x, t.y]) };
  };
  ipcMain.handle('bg:get', () => {
    const d = mapDir();
    return d ? bgInfo(d, readBackground(d)) : null;
  });
  ipcMain.handle('bg:pick', async (_e, bg: Background) => {
    const d = mapDir();
    const src = (await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Obrazy', extensions: ['bmp', 'png', 'jpg', 'jpeg'] }] })).filePaths[0];
    if (!d || !src) return null;
    let file = path.relative(d, src);
    if (file.startsWith('..') || path.isAbsolute(file)) {
      // spoza folderu mapy: kopia do mapy, bez nadpisywania innych plików
      const { name, ext } = path.parse(src);
      file = name + ext;
      for (let i = 2; fs.existsSync(path.join(d, file)) && !fs.readFileSync(path.join(d, file)).equals(fs.readFileSync(src)); i++) file = `${name}_${i}${ext}`;
      fs.copyFileSync(src, path.join(d, file));
    }
    return bgInfo(d, { ...bg, file, enabled: true });
  });
  ipcMain.handle('bg:save', (_e, dir: string, bg: Background): OkResult => {
    if (dir !== mapDir()) return { ok: false, error: 'Zmieniono mapę — ustaw tło ponownie.' };
    try {
      writeBackground(dir, bg);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
  ipcMain.handle('map:rotate', async (_e, req: RotateReq) => {
    const d = mapDir();
    if (!d) return { ok: false, error: 'Brak skonfigurowanej mapy.', objects: 0, splines: 0, moved: 0, warnings: [] };
    try {
      const r = await rotateArea(d, req, (label, percent) => win?.webContents.send('rotate:progress', label, percent));
      if (r.ok && !req.dryRun) {
        clearUndo(); // stare migawki kafli nie pasują już do TTData
        afterSplineWrite(d, (readTiles(d) ?? []).map((_t, i) => i));
      }
      return r;
    } catch (e) {
      return { ok: false, error: (e as Error).message, objects: 0, splines: 0, moved: 0, warnings: [] };
    }
  });
  const workGit = () => {
    if (!settings.workDir || !fs.existsSync(path.join(settings.workDir, '.git'))) throw new Error('Folder roboczy nie jest jeszcze podpięty pod repo.');
    return new GitRunner(settings.workDir, emit);
  };
  ipcMain.handle('git:versions', async () => {
    try {
      return { ok: true, versions: await listVersions(workGit()) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
  ipcMain.handle('git:restore', async (_e, ref: string) => {
    try {
      const r = await restoreVersion(workGit(), ref);
      clearUndo();
      setTimeout(() => win?.webContents.reload(), 4000); // po komunikacie w oknie
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
  ipcMain.handle('map:rotatePreview', (_e, poly: [number, number][]) => {
    const d = mapDir();
    return d ? rotatePreview(d, poly) : { lines: [], points: [] };
  });
  ipcMain.handle('scenery:list', () => {
    const d = mapDir();
    if (!d || !settings.omsiDir || !fs.existsSync(path.join(settings.omsiDir, 'Sceneryobjects'))) return { ok: false, items: [] };
    return { ok: true, items: listScenery(d) };
  });
  ipcMain.handle('scenery:defs', (_e, paths: string[]) => sceneryDefs(settings.omsiDir, paths));
  ipcMain.handle('vo:list', () => {
    const d = mapDir();
    return d ? listObjects(settings.omsiDir, d) : [];
  });
  ipcMain.handle('map:meta', () => {
    const d = mapDir();
    return d ? readMeta(d) : null;
  });
  ipcMain.handle('map:export', async (_e, meta: MapMeta) => {
    const d = mapDir();
    if (!d || !settings.omsiDir) return { ok: false, error: 'Skonfiguruj mapę i folder OMSI.' };
    try {
      return { ok: true, path: await exportMap(settings.omsiDir, d, (done, total) => win?.webContents.send('export:progress', done, total), new Date(), meta) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
  ipcMain.handle('spl:pick', (_e, x: number, y: number, maxDistM: number) => {
    const d = mapDir();
    return d && [x, y, maxDistM].every(Number.isFinite) ? pickSplinePoints(d, x, y, maxDistM) : [];
  });
  ipcMain.handle('spl:load', (_e, refs: SplinePointRef[]) => {
    const d = mapDir();
    return d && Array.isArray(refs) ? loadEditSplines(d, refs) : [];
  });
  ipcMain.handle('spl:apply', (_e, refs: SplinePointRef[], dx: number, dy: number, dz: number, arc: boolean) => {
    const d = mapDir();
    if (!d || !settings.workDir || !Array.isArray(refs)) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = applySplineEdit(d, refs, dx, dy, dz, arc !== false);
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  });
  // tekstury splinów: profil .sli z kopii zasobów mapy, obrazy z folderu OMSI (dekodowane raz i zapamiętane)
  const profileCache = new Map<string, ReturnType<typeof parseSliProfile> | null>();
  const textureCache = new Map<string, TextureImage | null>();
  ipcMain.handle('tex:profile', (_e, sli: string) => {
    if (!settings.workDir || typeof sli !== 'string') return null;
    const key = `${settings.workDir}|${sli.toLowerCase()}`;
    if (profileCache.has(key)) return profileCache.get(key) ?? null;
    let out: ReturnType<typeof parseSliProfile> | null = null;
    try {
      const full = safeJoin(assetsDir(settings.workDir), sli);
      if (full && fs.existsSync(full)) out = parseSliProfile(decodeCfg(fs.readFileSync(full)).text);
    } catch {
      out = null;
    }
    profileCache.set(key, out);
    return out;
  });
  ipcMain.handle('tex:image', (_e, sli: string, name: string): TextureImage | null => {
    if (!settings.omsiDir || typeof sli !== 'string' || typeof name !== 'string') return null;
    const file = resolveTexture(settings.omsiDir, sli, name, settings.mapFolder || undefined);
    if (!file) return null;
    if (textureCache.has(file)) return textureCache.get(file) ?? null;
    let out: TextureImage | null = null;
    try {
      const buf = fs.readFileSync(file);
      let img: RgbaImage | null = decodeImage(buf, file);
      if (!img) {
        // PNG i JPG dekoduje Electron; toBitmap() zwraca BGRA
        const ni = nativeImage.createFromPath(file);
        if (!ni.isEmpty()) {
          const { width, height } = ni.getSize();
          const bgra = ni.toBitmap();
          const rgba = new Uint8Array(bgra.length);
          for (let i = 0; i < bgra.length; i += 4) rgba.set([bgra[i + 2], bgra[i + 1], bgra[i], bgra[i + 3]], i);
          img = { w: width, h: height, data: rgba };
        }
      }
      if (img) {
        const small = downscale(img, 256);
        out = { w: small.w, h: small.h, data: small.data, avg: averageColor(small) };
      }
    } catch {
      out = null;
    }
    textureCache.set(file, out);
    return out;
  });
  ipcMain.handle('spl:box', (_e, x0: number, y0: number, x1: number, y1: number) => {
    const d = mapDir();
    return d && [x0, y0, x1, y1].every(Number.isFinite) ? pickSplinePointsInBox(d, x0, y0, x1, y1) : [];
  });
  ipcMain.handle('spl:check', () => {
    const d = mapDir();
    return d ? checkSplines(d) : [];
  });
  ipcMain.handle('spl:align', (_e, a: SplinePointRef, b: SplinePointRef) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = alignSplines(d, a, b);
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  });
  const undoRedo = (fn: typeof undoLast) => () => {
    const d = mapDir();
    if (!d || !settings.workDir) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = fn();
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  };
  ipcMain.handle('map:undo', undoRedo(undoLast));
  ipcMain.handle('map:redo', undoRedo(redoLast));
  ipcMain.handle('map:undoState', () => undoState());
  ipcMain.handle('spl:delete', (_e, refs: SplinePointRef[]) => {
    const d = mapDir();
    if (!d || !settings.workDir || !Array.isArray(refs)) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = deleteSplines(d, refs);
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  });
  ipcMain.handle('spl:create', (_e, req: NewSplineReq) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = createSpline(d, req);
    if (r.ok && r.tiles) afterSplineWrite(d, r.tiles);
    return r;
  });
  ipcMain.handle('tt:saveRoute', (_e, tripFile: string, segments: RouteSegment[], stations: StationEdits) => {
    const d = mapDir();
    if (!d || !settings.workDir) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    return saveTripRoute(d, tripFile, segments, stations);
  });
  ipcMain.handle('tt:saveLine', (_e, line: LineFile) => {
    const d = mapDir();
    if (!d) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = saveLine(d, line);
    if (r.ok) emit('app', `Zapisano linię: ${line.file}`);
    return r;
  });
  ipcMain.handle('tt:saveTrip', (_e, trip: TripFile) => {
    const d = mapDir();
    if (!d) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = saveTrip(d, trip);
    if (r.ok) emit('app', `Zapisano kurs: ${trip.file}`);
    return r;
  });

  ipcMain.handle('map:objpaths', () => (settings.workDir ? loadObjPaths(settings.workDir) : null));
  ipcMain.handle('map:stops', () => (settings.workDir ? loadMapStops(settings.workDir) : null));
  ipcMain.handle('map:saveStop', (_e, tileFile: string, id: string, params: string[]) => {
    const d = mapDir();
    if (!d) return { ok: false, error: 'Brak skonfigurowanej mapy.' };
    const r = saveStopParams(d, tileFile, id, params);
    if (r.ok) {
      updateStopsCache(settings.workDir, tileFile, id, params);
      emit('app', `Zapisano przystanek ${id} (${params[0]}) w ${tileFile}.`);
    }
    return r;
  });
  ipcMain.handle('map:splines', () => (settings.workDir ? loadMapSplines(settings.workDir) : null));

  ipcMain.handle('console:history', () => consoleBuffer);

  ipcMain.handle('win:control', (_e, action: string) => {
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
    else if (action === 'close') win.close();
  });
  ipcMain.handle('win:isMaximized', () => !!win?.isMaximized());
}

function buildMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Plik',
        submenu: [
          { label: 'Otwórz projekt…', accelerator: 'CmdOrCtrl+O', click: () => void openProject().then((r) => r.ok || dialog.showErrorBox('VibeEditor', r.error ?? '')) },
          { label: 'Ustawienia…', accelerator: 'CmdOrCtrl+,', click: () => win?.webContents.send('ui:openSettings') },
          { type: 'separator' },
          { role: 'quit', label: 'Zakończ' },
        ],
      },
      { label: 'Widok', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }] },
    ]),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  // rysowanie mapy na GPU także na kartach, które Chromium domyślnie pomija
  for (const flag of ['ignore-gpu-blocklist', 'enable-gpu-rasterization', 'enable-zero-copy']) app.commandLine.appendSwitch(flag);
  void app.whenReady().then(() => {
    settings = loadSettings(settingsFile());
    runner = new ClaudeRunner({
      getCwd: () => settings.workDir,
      getClaudePath: () => settings.claudePath,
      emit,
      onSuccess: (ids) => {
        taskStore()?.archive(ids);
        applyFailedNow(0); // zadania zgłoszone przez Claude w _vibe/failed.ve → „Odrzucone”
        win?.webContents.send('tasks:changed');
      },
    });
    runner.on('state', (s: RunState) => win?.webContents.send('run:state', s));

    registerIpc();
    buildMenu();
    createWindow();
    emit('app', 'VibeEditor uruchomiony.');
    // Claude Free nie daje sygnału końca pracy, więc failed.ve (gdy się pojawi) łapiemy okresowo
    setInterval(() => {
      if (projectOpen && settings.configured && runner.state.status !== 'running') applyFailedNow(2000);
    }, 3000);
  });

  app.on('window-all-closed', () => {
    runner?.stop();
    app.quit();
  });
}
