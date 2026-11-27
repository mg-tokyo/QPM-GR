import { pageWindow, shareGlobal } from '../../core/pageContext';
import { log } from '../../utils/logger';
import { getStatsSnapshot } from '../../store/stats';
import {
  logCatalogStatus,
  diagnoseCatalogs,
  getCatalogs,
  areCatalogsReady,
  waitForCatalogs,
  forceWeatherCatalogRefresh,
} from '../../catalogs/gameCatalogs';
import { setupGardenInspector } from '../../ui/standalone/publicRoomsWindow';
import { exposeValidationCommands } from '../../utils/validationCommands';
import { registerUniversalProbe } from '../universalProbe';
import { createWsMonitor } from '../wsMonitor';
import { QPM_DEBUG_API } from './apiObject';
import { isDevModeEnabled, setDevModeEnabled } from '../../core/devMode';
import { renderCopyPayload } from '../../diagnostics/copyPayload';
import { getCapturedGameVersion } from '../../diagnostics/gameVersionCapture';
import { getCurrentVersion } from '../../utils/versionChecker';
import { startPerfBusyTimer } from './perfBusyTimer';

// Phase-10 debug exposure: attaches late-bound entries to QPM_DEBUG_API and
// publishes __QPM_INTERNAL__ once the stores/features they read are running.
export async function exposeLateDebugApis(debugGlobalsEnabled: boolean): Promise<void> {
  if (debugGlobalsEnabled) {
    const gardenCommands = setupGardenInspector();
    shareGlobal('QPM_INSPECT_GARDEN', gardenCommands.QPM_INSPECT_GARDEN);
    shareGlobal('QPM_EXPOSE_GARDEN', gardenCommands.QPM_EXPOSE_GARDEN);
    shareGlobal('QPM_CURRENT_TILE', gardenCommands.QPM_CURRENT_TILE);
    (QPM_DEBUG_API as any).inspectGarden = gardenCommands.QPM_INSPECT_GARDEN;
    (QPM_DEBUG_API as any).exposeGarden = gardenCommands.QPM_EXPOSE_GARDEN;
    (QPM_DEBUG_API as any).currentTile = gardenCommands.QPM_CURRENT_TILE;
  }

  // Expose shop stock for debugging
  const { getShopStockState } = await import('../../store/shopStock');
  (QPM_DEBUG_API as any).shopStock = getShopStockState;

  // Expose stats + hatch stats for debugging
  (QPM_DEBUG_API as any).stats = getStatsSnapshot;
  const { getHatchStatsSnapshot, resetHatchStats } = await import('../../store/hatchStatsStore');
  (QPM_DEBUG_API as any).hatchStats = getHatchStatsSnapshot;
  (QPM_DEBUG_API as any).resetHatchStats = resetHatchStats;
  const {
    getPitySnapshot, resetPityTracker, rebuildPityItem, rebuildPityAll, getPityLog, healPityViolations,
    getPitySource, getGamePityCounts, unmatchedGamePityKeys,
  } = await import('../../store/pityTracker');
  const { getGameAccountLastError } = await import('../../services/gameAccount');
  (QPM_DEBUG_API as any).pity = {
    // Saved keys unchanged (LGH reads them, PLT-1); `source` + `gameCounts` are additive (DAT-9 D5).
    snapshot: () => ({ ...getPitySnapshot(), source: getPitySource(), gameCounts: getGamePityCounts()?.counts ?? null }),
    game: () => {
      const game = getGamePityCounts();
      return game
        ? { present: true, keys: Object.keys(game.counts).length, unknownKeys: game.unknownKeys, unmatched: unmatchedGamePityKeys(game) }
        : { present: false, keys: 0, unknownKeys: [], unmatched: [] };
    },
    reset: resetPityTracker,
    accountError: getGameAccountLastError,
    log: getPityLog,
    rebuild: (kind?: import('../../catalogs/pityThresholds').PityKind, itemId?: string) =>
      (kind && itemId ? rebuildPityItem(kind, itemId) : rebuildPityAll()),
    check: healPityViolations,
  };
  const { resetStats } = await import('../../store/stats');
  (QPM_DEBUG_API as any).resetStats = resetStats;
  const { getStatsRecorderStatus } = await import('../../store/statsRecorder');
  (QPM_DEBUG_API as any).statsRecorder = { status: getStatsRecorderStatus };

  // Expose jotai debug namespace (lazy — loads full debug API on first method call)
  const jotaiNs: Record<string, unknown> = {};
  for (const method of ['listAtoms', 'readAtom', 'shopStock', 'captureInfo'] as const) {
    Object.defineProperty(jotaiNs, method, {
      get() {
        return async (...args: unknown[]) => {
          const { getDebugApi } = await import('../debugApi');
          const api = await getDebugApi();
          const fn = (api.jotai as Record<string, unknown>)[method];
          return typeof fn === 'function' ? (fn as Function)(...args) : fn;
        };
      },
      configurable: true,
      enumerable: true,
    });
  }
  (QPM_DEBUG_API as any).jotai = jotaiNs;

  // Expose atoms debug namespace (lazy — loads full debug API on first method call)
  const atomsNs: Record<string, unknown> = {};
  for (const method of ['discover', 'health', 'read', 'list', 'status', 'explain', 'explainAll', 'divergence', 'simulateSourceLoss', 'restoreSource', 'stats'] as const) {
    Object.defineProperty(atomsNs, method, {
      get() {
        return async (...args: unknown[]) => {
          const { getDebugApi } = await import('../debugApi');
          const api = await getDebugApi();
          const fn = (api.atoms as Record<string, unknown>)[method];
          return typeof fn === 'function' ? (fn as Function)(...args) : fn;
        };
      },
      configurable: true,
      enumerable: true,
    });
  }
  (QPM_DEBUG_API as any).atoms = atomsNs;

  // Expose catalog functions to global debug API
  (QPM_DEBUG_API as any).getCatalogs = getCatalogs;
  (QPM_DEBUG_API as any).areCatalogsReady = areCatalogsReady;
  (QPM_DEBUG_API as any).waitForCatalogs = waitForCatalogs;
  (QPM_DEBUG_API as any).logCatalogStatus = logCatalogStatus;
  (QPM_DEBUG_API as any).diagnoseCatalogs = diagnoseCatalogs;
  (QPM_DEBUG_API as any).forceWeatherCatalogRefresh = forceWeatherCatalogRefresh;

  // Expose flora blueprint + stitcher diagnostics
  const { diagnoseFloraBlueprints, testStitch, testStitchAll } = await import('../../sprite-v2/stitcher');
  (QPM_DEBUG_API as any).floraBlueprint = diagnoseFloraBlueprints;
  (QPM_DEBUG_API as any).testStitch = testStitch;
  (QPM_DEBUG_API as any).testStitchAll = testStitchAll;

  // Expose garden snapshot for debugging
  const { getGardenSnapshot, getMapSnapshot, isGardenBridgeReady } = await import('../../features/garden/bridge');
  (QPM_DEBUG_API as any).getGardenSnapshot = getGardenSnapshot;
  (QPM_DEBUG_API as any).getMapSnapshot = getMapSnapshot;
  (QPM_DEBUG_API as any).isGardenBridgeReady = isGardenBridgeReady;

  const { getNpcDialogueDiagnostics, restartCompanionInjector } = await import('../../features/npcDialogue');
  (QPM_DEBUG_API as any).npcDialogue = { diagnostics: getNpcDialogueDiagnostics, restartInjector: restartCompanionInjector };
  const popupSilencer = await import('../../features/popupSilencer');
  (QPM_DEBUG_API as any).popupSilencer = {
    diagnostics: popupSilencer.getPopupSilencerDiagnostics,
    settings: popupSilencer.getPopupSilencerSettings,
    setAbilities: popupSilencer.setSilencedAbilities,
    setLevelUps: popupSilencer.setLevelUpsSilenced,
  };
  const alertHub = await import('../../features/alertHub');
  const { notify, onNotifications } = await import('../../core/notifications');
  type HistoryRow = { feature: string; level: string; message: string; timestamp: number; title?: string; body?: string; iconUrl?: string };
  const readHistory = (feature?: string): HistoryRow[] => {
    let snap: HistoryRow[] = [];
    onNotifications((events) => {
      snap = events.map(({ feature: f, level, message, timestamp, title, body, iconUrl }) => ({
        feature: f, level, message, timestamp,
        ...(title !== undefined ? { title } : {}),
        ...(body !== undefined ? { body } : {}),
        ...(iconUrl !== undefined ? { iconUrl } : {}),
      }));
    })();
    return feature ? snap.filter((e) => e.feature === feature) : snap;
  };
  (QPM_DEBUG_API as any).alertHub = {
    history: readHistory,
    // QPM's own History feed only (e.g. a versionChecker message), never game state.
    notify: (feature: string, message: string, level: 'info' | 'success' | 'warn' | 'error' = 'info') => notify({ feature, level, message }).id,
    state: alertHub.getAlertHubState,
    setSoundsOn: alertHub.setAlertSoundsOn,
    registerRow: alertHub.registerAlertRow,
    setRowEnabled: alertHub.setAlertRowEnabled,
    setRowSound: alertHub.setAlertRowSound,
    raise: alertHub.raiseAlert,
    test: alertHub.testAlertHub,
    desktop: alertHub.getDesktopState,
    setDesktopOn: alertHub.setDesktopOn,
    setRowDesktop: alertHub.setRowDesktop,
    requestDesktop: alertHub.requestDesktopPermission,
    // Centre linked rows through the hub resolvers (ALR-17.4b); icon reported as length + head only.
    linkedRows: async () => {
      const { getLinkedRows } = await import('../../ui/alertCentre/linkedRows');
      return getLinkedRows().map((row) => {
        const def = { ...row, defaultSound: 'none' };
        const icon = alertHub.resolveRowIcon(def);
        return { id: row.id, iconLength: icon?.length ?? 0, iconHead: icon?.slice(0, 22) ?? null, summary: alertHub.resolveRowSummary(def), accent: alertHub.resolveRowAccent(def) };
      });
    },
  };
  const wip = await import('../../utils/wipFeatures');
  const loadedWithAlerts = wip.areAlertsWipEnabled();
  const wipState = (): { enabled: boolean; reloadNeeded: boolean } => {
    const enabled = wip.areAlertsWipEnabled();
    return { enabled, reloadNeeded: enabled !== loadedWithAlerts };
  };
  (QPM_DEBUG_API as any).alertsWip = {
    on: () => { wip.setAlertsWipEnabled(true); return wipState(); },
    off: () => { wip.setAlertsWipEnabled(false); return wipState(); },
    state: wipState,
  };
  const hungerAlarm = await import('../../features/pets/hungerAlarm');
  (QPM_DEBUG_API as any).hungerAlarm = {
    state: hungerAlarm.getHungerAlarmDiagnostics,
    setDefault: hungerAlarm.setHungerAlarmDefault,
    setPet: hungerAlarm.setPetHungerThreshold,
  };
  const troughAlarm = await import('../../features/pets/troughAlarm');
  (QPM_DEBUG_API as any).troughAlarm = {
    state: troughAlarm.getTroughAlarmDiagnostics,
    setLowAt: troughAlarm.setTroughLowAt,
  };
  const nightfallAlarm = await import('../../features/nightfallAlarm');
  (QPM_DEBUG_API as any).nightfallAlarm = {
    state: nightfallAlarm.getNightfallAlarmState,
    setLead: nightfallAlarm.setNightfallLeadMinutes,
  };
  const roomFull = await import('../../features/room/roomFull');
  (QPM_DEBUG_API as any).roomFull = {
    state: roomFull.getRoomFullAlarmState,
    setMinPlayers: roomFull.setRoomFullMinPlayers,
    preview: () => roomFull.previewRoomFullCard() !== null,
  };
  const { loadCamera3dDebugApi } = await import('../../features/camera3d');
  (QPM_DEBUG_API as any).camera3d = await loadCamera3dDebugApi();
  const { loadSpectatorDebugApi } = await import('../../features/spectator');
  (QPM_DEBUG_API as any).spectator = await loadSpectatorDebugApi();

  // Also expose to __QPM_INTERNAL__ for legacy/diagnostic access
  const { getGardenFiltersConfig, updateGardenFiltersConfig, applyGardenFiltersNow } = await import('../../features/garden/filters');
  const { getJotaiSubscriptionStats, debugReactiveRouting } = await import('../../core/jotaiBridge');
  const { getReactiveStats, getReactiveEntryCosts } = await import('../../core/reactive/manager');
  const { storage: reactiveKillStorage } = await import('../../utils/storage');
  const KILL_SWITCH_KEYS = {
    state:     'qpm.perf.reactive.stateEnabled',
    client:    'qpm.perf.reactive.clientEnabled',
    composite: 'qpm.perf.reactive.compositeEnabled',
    dynamic:   'qpm.perf.reactive.dynamicEnabled',
  } as const;
  type ReactiveTierName = keyof typeof KILL_SWITCH_KEYS;
  const setReactiveKillSwitch = (tier: ReactiveTierName, enabled: boolean): { tier: string; key: string; enabled: boolean } => {
    const key = KILL_SWITCH_KEYS[tier];
    if (!key) throw new Error(`Unknown tier "${tier}". Use one of: ${Object.keys(KILL_SWITCH_KEYS).join(', ')}. Reload after flipping.`);
    reactiveKillStorage.set(key, enabled);
    return { tier, key, enabled };
  };
  const getReactiveKillSwitches = (): Record<ReactiveTierName, boolean> => {
    const out = {} as Record<ReactiveTierName, boolean>;
    for (const [tier, key] of Object.entries(KILL_SWITCH_KEYS) as Array<[ReactiveTierName, string]>) {
      out[tier] = reactiveKillStorage.get<boolean>(key, true);
    }
    return out;
  };
  const {
    getCommandSequencerStats,
    isEnvelopeEnabled,
    setEnvelopeEnabled,
    isSequencerEnabled,
    setSequencerEnabled,
    getSendChainReport,
  } = await import('../../websocket/commandSequencer');
  const { transportAudit, resolveTransport, getSendBudgetStats } = await import('../../websocket/transport');
  const wireEvents = await import('../../websocket/wireEvents');
  const { onNativeSend, getNativeSendObserverStatus } = await import('../../websocket/nativeSendObserver');
  const { sendToggleLockItem, sendToggleLockItemResult } = await import('../../features/pets/teamActions');
  const commandSequencer = {
    stats: getCommandSequencerStats,
    isEnvelopeEnabled,
    setEnvelopeEnabled,
    isSequencerEnabled,
    setSequencerEnabled,
    transportAudit,
    resolveTransport,
    sendBudget: getSendBudgetStats,
    // Real QPM send through sendRoomAction (reversible) for live transport checks.
    debugToggleLock: sendToggleLockItem,
    // Same send returning transport + awaitResult, for live sequencer checks.
    debugToggleLockResult: sendToggleLockItemResult,
    chain: getSendChainReport,
    // Read-only subscriptions; each returns an unsubscribe.
    events: {
      onCommandResult: wireEvents.onCommandResult,
      onEnvelopeSequenced: wireEvents.onEnvelopeSequenced,
      onInboundHeartbeat: wireEvents.onInboundHeartbeat,
      onNativeSend,
      listenerCounts: () => ({ ...wireEvents.getWireEventListenerCounts(), nativeSend: getNativeSendObserverStatus().listenerCount }),
    },
  };
  const { getRiveRules, reapplyAllRiveRules } = await import('../../features/standalone/riveControl');
  const riveControl = {
    rules: () => getRiveRules(),
    reapply: () => reapplyAllRiveRules(),
  };

  const setDevMode = (enabled: boolean): { enabled: boolean } => {
    setDevModeEnabled(!!enabled);
    return { enabled: isDevModeEnabled() };
  };
  const isDevMode = (): boolean => isDevModeEnabled();

  // Perf-verification surface: the hook-scan budget counters and the perf
  // monitor's window snapshot were unreadable live before this (R3/V1 gaps).
  const { getScanStats } = await import('../../catalogs/catalogLoader/scan');
  const { getPerfSnapshot } = await import('../../diagnostics/perfMonitor');

  const { _snapshotForDebug } = await import('../../features/gardenQol/instaHarvest');
  const { getKinds: getHarvestKinds, getUserToggles: getHarvestToggles } = await import('../../features/gardenQol/holdHarvestKinds');
  const instaHarvestSnapshot = (): unknown => {
    const base = _snapshotForDebug();
    return {
      ...(base as Record<string, unknown>),
      kinds: getHarvestKinds(),
      userToggles: getHarvestToggles(),
    };
  };

  // A literal-false define lets the bundler drop the import, so release builds carry no fixture code.
  const fixture = __QPM_FIXTURE__ ? (await import('../fixture')).createFixtureApi() : undefined;

  const globalTarget = pageWindow;
  (globalTarget as any).__QPM_INTERNAL__ = {
    ...(globalTarget as any).__QPM_INTERNAL__,
    ...(fixture ? { fixture } : {}),
    getGardenSnapshot,
    getMapSnapshot,
    isGardenBridgeReady,
    getGardenFiltersConfig,
    updateGardenFiltersConfig,
    applyGardenFiltersNow,
    getJotaiSubscriptionStats,
    getReactiveStats,
    getReactiveEntryCosts,
    setReactiveKillSwitch,
    getReactiveKillSwitches,
    debugReactiveRouting,
    commandSequencer,
    riveControl,
    setDevMode,
    isDevMode,
    instaHarvestSnapshot,
    getScanStats,
    getPerfSnapshot,
    // Read-only copy of the Diagnostics "Copy for Discord" text for the triage
    // pipeline's debug-Chrome capture. Never touches the clipboard.
    diagnosticsReport: () => ({
      text: renderCopyPayload(),
      qpmVersion: getCurrentVersion(),
      gameVersion: getCapturedGameVersion(),
      capturedAt: new Date().toISOString(),
    }),
    gameStateConsumerCosts: async () => { const m = await import('../../core/gameState'); return m.consumerCosts(); },
    gameStateStop: async () => { const m = await import('../../core/gameState'); m.stopGameState(); },
    gameStateStart: async () => { const m = await import('../../core/gameState'); m.initGameState(); },
  };


  // Also expose to window for easy console access
  if (debugGlobalsEnabled && typeof window !== 'undefined') {
    (window as any).__QPM_DiagnoseCatalogs = diagnoseCatalogs;
    log('__QPM_DiagnoseCatalogs() available in console');
  }

  // Expose validation commands for testing
  if (debugGlobalsEnabled) {
    registerUniversalProbe(QPM_DEBUG_API as Record<string, unknown>);
    (QPM_DEBUG_API as Record<string, unknown>).ws = createWsMonitor();
    // Long-task attribution check: the Perf line should name this timer as QPM's share.
    (QPM_DEBUG_API as Record<string, unknown>).perfBusyTimer = startPerfBusyTimer;
    shareGlobal('QPM_DEBUG_API', QPM_DEBUG_API);
    shareGlobal('QPM', QPM_DEBUG_API);
    exposeValidationCommands();
  }
}
