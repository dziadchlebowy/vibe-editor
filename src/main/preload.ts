import { contextBridge, ipcRenderer } from 'electron';
import type { VeApi } from '../shared/api.ts';
import type { ConsoleLine, RunState } from '../shared/types.ts';

const api: VeApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  inspectWorkDir: (dir) => ipcRenderer.invoke('work:inspect', dir),
  saveSettings: (req) => ipcRenderer.invoke('settings:save', req),

  checkClaude: (p) => ipcRenderer.invoke('claude:check', p),
  openClaudeLogin: (p) => ipcRenderer.invoke('claude:openLogin', p),

  listTasks: () => ipcRenderer.invoke('tasks:list'),
  addTask: (input) => ipcRenderer.invoke('tasks:add', input),
  updateTask: (id, input) => ipcRenderer.invoke('tasks:update', id, input),
  deleteTask: (id) => ipcRenderer.invoke('tasks:delete', id),
  restoreTask: (id) => ipcRenderer.invoke('tasks:restore', id),
  getExportMeta: () => ipcRenderer.invoke('map:meta'),
  resolveTask: (id) => ipcRenderer.invoke('tasks:resolve', id),
  setTaskChecked: (id, checked) => ipcRenderer.invoke('tasks:setChecked', id, checked),

  startRun: (ids) => ipcRenderer.invoke('run:start', ids),
  stopRun: () => ipcRenderer.invoke('run:stop'),
  resumeRun: () => ipcRenderer.invoke('run:resume'),
  getRunState: () => ipcRenderer.invoke('run:state'),

  getMapOverview: () => ipcRenderer.invoke('map:overview'),
  reindexMap: () => ipcRenderer.invoke('map:reindex'),
  isMapIndexing: () => ipcRenderer.invoke('map:indexing'),
  getCatalog: () => ipcRenderer.invoke('map:catalog'),
  getMapSplines: () => ipcRenderer.invoke('map:splines'),
  getMapStops: () => ipcRenderer.invoke('map:stops'),
  getMapObjPaths: () => ipcRenderer.invoke('map:objpaths'),
  saveStop: (tileFile, id, params) => ipcRenderer.invoke('map:saveStop', tileFile, id, params),

  getConsoleHistory: () => ipcRenderer.invoke('console:history'),

  loadTimetable: () => ipcRenderer.invoke('tt:load'),
  saveLine: (line) => ipcRenderer.invoke('tt:saveLine', line),
  saveTrip: (trip) => ipcRenderer.invoke('tt:saveTrip', trip),
  getTripRoute: (tripFile) => ipcRenderer.invoke('tt:route', tripFile),
  pickLinkNode: (x, y, maxDistM) => ipcRenderer.invoke('link:node', x, y, maxDistM),
  planLink: (a, b) => ipcRenderer.invoke('link:plan', a, b),
  newVibeObject: (sub, name) => ipcRenderer.invoke('vo:new', sub, name),
  saveVibeObject: (sub, req) => ipcRenderer.invoke('vo:save', sub, req),
  listScenery: () => ipcRenderer.invoke('scenery:list'),
  sceneryDefs: (paths) => ipcRenderer.invoke('scenery:defs', paths),
  listVibeObjects: () => ipcRenderer.invoke('vo:list'),
  exportMap: (meta) => ipcRenderer.invoke('map:export', meta),
  onExportProgress: (cb) => { ipcRenderer.on('export:progress', (_e, done, total) => cb(done, total)); },
  listUnderlays: (dir) => ipcRenderer.invoke('under:list', dir),
  getBackground: () => ipcRenderer.invoke('bg:get'),
  pickBackground: (bg) => ipcRenderer.invoke('bg:pick', bg),
  saveBackground: (dir, bg) => ipcRenderer.invoke('bg:save', dir, bg),
  projectState: () => ipcRenderer.invoke('project:state'),
  openProject: (dir) => ipcRenderer.invoke('project:open', dir),
  closeProject: () => ipcRenderer.invoke('project:close'),
  pickUnderlayDir: () => ipcRenderer.invoke('under:pick'),
  readUnderlay: (file) => ipcRenderer.invoke('under:read', file),
  loadVibeGrid: () => ipcRenderer.invoke('grid:load'),
  saveVibeGrid: (dir, data) => ipcRenderer.invoke('grid:save', dir, data),
  moveVibeGrid: (dir, data, radius, dryRun) => ipcRenderer.invoke('grid:move', dir, data, radius, dryRun),
  rotateArea: (req) => ipcRenderer.invoke('map:rotate', req),
  listGitVersions: () => ipcRenderer.invoke('git:versions'),
  restoreGitVersion: (ref) => ipcRenderer.invoke('git:restore', ref),
  rotatePreview: (poly) => ipcRenderer.invoke('map:rotatePreview', poly),
  onRotateProgress: (cb) => { ipcRenderer.on('rotate:progress', (_e, label, percent) => cb(label, percent)); },
  createLink: (a, b, reverse) => ipcRenderer.invoke('link:create', a, b, reverse),
  pickSplinePoints: (x, y, maxDistM) => ipcRenderer.invoke('spl:pick', x, y, maxDistM),
  getSliProfile: (sli) => ipcRenderer.invoke('tex:profile', sli),
  getSliTexture: (sli, name) => ipcRenderer.invoke('tex:image', sli, name),
  pickSplinePointsInBox: (x0, y0, x1, y1) => ipcRenderer.invoke('spl:box', x0, y0, x1, y1),
  checkSplines: () => ipcRenderer.invoke('spl:check'),
  alignSplines: (a, b) => ipcRenderer.invoke('spl:align', a, b),
  undoMap: () => ipcRenderer.invoke('map:undo'),
  redoMap: () => ipcRenderer.invoke('map:redo'),
  undoState: () => ipcRenderer.invoke('map:undoState'),
  loadEditSplines: (refs) => ipcRenderer.invoke('spl:load', refs),
  applySplineEdit: (refs, dx, dy, dz, arc) => ipcRenderer.invoke('spl:apply', refs, dx, dy, dz, arc),
  deleteSplines: (refs) => ipcRenderer.invoke('spl:delete', refs),
  createSpline: (req) => ipcRenderer.invoke('spl:create', req),
  hoverTrack: (x, y, maxDistM, fromLine) => ipcRenderer.invoke('tt:hover', x, y, maxDistM, fromLine),
  saveTripRoute: (tripFile, segments, stations) => ipcRenderer.invoke('tt:saveRoute', tripFile, segments, stations),

  windowControl: (action) => ipcRenderer.invoke('win:control', action),
  isWindowMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  onWindowState: (cb) => {
    ipcRenderer.on('win:state', (_e, maximized: boolean) => cb(maximized));
  },

  onConsoleLine: (cb) => {
    ipcRenderer.on('console:line', (_e, line: ConsoleLine) => cb(line));
  },
  onRunState: (cb) => {
    ipcRenderer.on('run:state', (_e, state: RunState) => cb(state));
  },
  onTasksChanged: (cb) => {
    ipcRenderer.on('tasks:changed', () => cb());
  },
  onMapChanged: (cb) => {
    ipcRenderer.on('map:changed', () => cb());
  },
  onOpenSettings: (cb) => {
    ipcRenderer.on('ui:openSettings', () => cb());
  },
};

contextBridge.exposeInMainWorld('ve', api);
