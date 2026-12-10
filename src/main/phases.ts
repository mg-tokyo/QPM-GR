import { diag, warnCore } from './_diagnostics';
import { yieldToBrowser } from '../utils/scheduling/scheduling';
import { initializeAntiAfk } from '../features/standalone/antiAfk';
import { startInventoryStore } from '../store/inventory';
import { startHutchStore } from '../store/hutch';
import { startSeedSiloStore } from '../store/seedSilo';
import { startDecorShedStore } from '../store/decorShed';
import { startToolShackStore } from '../store/toolShack';
import { startPetInfoStore } from '../store/pets';
import { startAbilityTriggerStore } from '../store/abilityLogs';
import { startActivityLogEnhancer, isActivityLogEnhancerEnabled } from '../features/activity/activityLogNativeEnhancer';
import { initializeStatsStore } from '../store/stats';
import { initializePetXpTracker } from '../store/petXpTracker';
import { initializeXpTracker } from '../store/xpTracker';
import { initializeMutationValueTracking } from '../features/mutations/valueTracking';
import { initEconomyTracker } from '../store/economyTracker';
import { initializeAutoFavorite } from '../features/standalone/autoFavorite';
import { startBulkFavorite } from '../features/standalone/bulkFavorite';
import { initializeFoodRules } from '../features/pets/foodRules';
import { startSellSnapshotWatcher } from '../store/sellSnapshot';
import { initPetTeamsStore } from '../store/petTeams';
import { initPetActivityStore } from '../store/petActivity';
import { initPetTeamsSync } from '../store/petTeamsSync';
import { startGardenBridge } from '../features/garden/bridge';
import { initializeGardenFilters } from '../features/garden/filters';
import { initializeHarvestReminder, configureHarvestReminder } from '../features/garden/harvestReminder';
import { initializeTurtleTimer, configureTurtleTimer } from '../features/pets/turtleTimer';
import { startMutationReminder } from '../features/mutations/reminder';
import { startMutationTracker } from '../features/mutations/tracker';
import { startMutationEta } from '../features/garden/mutationEta';
import { startMutationEtaBell } from '../features/garden/mutationEtaBell';
import { startMutationGainTracker } from '../features/garden/mutationGain';
import { startEggReady } from '../features/garden/eggReady';
import { startCropMaxSize } from '../features/garden/cropMaxSize';
import { startJournalSeeds } from '../features/journalSeeds';
import { startMountStateTracker } from '../store/mountState';
import { startLocker } from '../features/locker/index';
import { startAutoStore } from '../features/autoStore';
import { startSuperCleanser } from '../features/superCleanser';
import { startGardenQol } from '../features/gardenQol/index';
import { startCropBoostTracker } from '../features/pets/cropBoostTracker';
import { startPetOptimizer } from '../features/pets/optimizer';
import { startHungerDrain } from '../features/pets/hungerDrain';
import { startHungerAlarm } from '../features/pets/hungerAlarm';
import { startTroughAlarm } from '../features/pets/troughAlarm';
import { startChargedReadyAlarm } from '../features/chargedAbilities';
import { startMaxStrAlarm } from '../features/pets/maxStrAlarm';
import { initTooltipInjection } from '../features/standalone/tooltipInjection';
import { startNativeFeedIntercept } from '../features/pets/nativeFeedIntercept';
import { startController } from '../features/input/controller/index';
import { startShopKeybinds } from '../features/shop/keybinds';
import { startKeybindDispatcher } from '../features/input/keybinds';
import { startMultiStorage } from '../features/multiStorage';
import { startMultiShop } from '../features/multiShop';
import { startShopRates } from '../features/shopRates';
import { startStorageValue } from '../features/economy/storageValue';
import { startStorageValueOverlay } from '../ui/economy/storageValueOverlay';
import { startInventoryCapacity } from '../features/economy/inventoryCapacity';
import { startInventoryCapacityOverlay } from '../ui/economy/inventoryCapacityOverlay';
import { startNpcDialogue } from '../features/npcDialogue';
import { startPopupSilencer } from '../features/popupSilencer';
import { startForecastWidget } from '../ui/forecastWidget';
import { startNightfallAlarm } from '../features/nightfallAlarm';
import { startRoomFullAlarm } from '../features/room/roomFull';
import { startAlertHub } from '../features/alertHub';
import { startCamera3d } from '../features/camera3d';
import { startSpectator } from '../features/spectator';
import { startGameUpdateRefresh } from '../features/standalone/gameUpdateRefresh';
import { initTextureSwapper, TEXTURE_MANIPULATOR_ENABLED } from '../features/standalone/textureSwapper';
import { exposeAriesBridge } from '../integrations/ariesBridge';
import { startNativeCardViewDiagnostics } from '../integrations/nativeCardView';
import { initTDCustomDesigns } from '../features/towerDefense/customDesigns/store';
import { startDayCycleSource } from '../catalogs/logic/dayCycleCatalog';
import { startDayClockDriftCheck } from '../catalogs/logic/dayCycleClock';
import { startMutationRulesSource } from '../catalogs/logic/mutationRulesCatalog';
import { startRarePatchPairsSource } from '../catalogs/logic/rarePatchPairsCatalog';
import { startBagLimitSource } from '../catalogs/logic/bagLimitCatalog';
import { startChargedAbilityRulesSource } from '../catalogs/logic/chargedAbilityRulesCatalog';
import { startGameHotkeysSource } from '../catalogs/logic/gameHotkeysCatalog';
import { startGamePanelsSource } from '../catalogs/logic/gamePanelsCatalog';
import { getServerNowMs } from '../store/serverClock';
import { areAlertsWipEnabled } from '../utils/wipFeatures';
import type { QpmConfig } from './config';

// Store/feature init ladder (init phases 1–9). Sequencing and yield points
// are load-bearing — do not reorder without checking dependents.
// QPM FULL PRIVATE's apply-transforms.js anchors automation injection to the
// antiAfk import line above and to the "Phase 3" comment — keep both literal.
export async function runFeaturePhases(cfg: QpmConfig): Promise<void> {
  await initializeAntiAfk().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:antiAfk' }, error);
  });
  await startInventoryStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:inventoryStore' }, error);
  });
  await startHutchStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:hutchStore' }, error);
  });
  await startSeedSiloStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:seedSiloStore' }, error);
  });
  await startDecorShedStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:decorShedStore' }, error);
  });
  await startToolShackStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:toolShackStore' }, error);
  });
  await yieldToBrowser();
  await startPetInfoStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:petInfoStore' }, error);
  });
  await startAbilityTriggerStore().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:abilityTriggerStore' }, error);
  });
  await yieldToBrowser();
  if (isActivityLogEnhancerEnabled()) {
    await startActivityLogEnhancer().catch((error) => {
      warnCore('QPM-INIT-001', { what: 'phase:activityLog' }, error);
    });
  } else {
    diag.debug('Activity Log enhancer disabled by config');
  }
  // OPTIMIZATION: Initialize core stores in batches with yields to prevent main thread blocking
  // Phase 1: Critical stores that other features depend on
  initializeStatsStore();
  initializePetXpTracker();
  const { startFriendBonusStore } = await import('../store/friendBonus');
  startFriendBonusStore();
  await yieldToBrowser(); // Let browser paint

  // Phase 2: XP tracking and inventory
  initializeXpTracker();
  startDayCycleSource();
  startDayClockDriftCheck(() => getServerNowMs() ?? Date.now());
  startMutationRulesSource();
  startRarePatchPairsSource();
  startBagLimitSource();
  startChargedAbilityRulesSource();
  startGameHotkeysSource();
  startGamePanelsSource();
  initializeMutationValueTracking();
  const { initHatchStatsStore } = await import('../store/hatchStatsStore');
  initHatchStatsStore();
  initEconomyTracker().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:economyTracker' }, error);
  });
  await yieldToBrowser();
  const { startPetHatchingTracker } = await import('../store/petHatchingTracker');
  await startPetHatchingTracker().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:petHatchingTracker' }, error);
  });
  const { startPityTracker } = await import('../store/pityTracker');
  startPityTracker();
  await yieldToBrowser();

  // Phase 3: Auto-favorite and bulk operations
  initializeAutoFavorite();
  startBulkFavorite();
  initializeFoodRules();
  await startSellSnapshotWatcher();
  await yieldToBrowser();

  // Phase 3b: Pet Teams (needs inventory + pet stores ready)
  initPetActivityStore();
  initPetTeamsStore();
  await yieldToBrowser();

  // Phase 3c: Pet Teams native sync (needs petTeams store + jotai bridge ready)
  await initPetTeamsSync().catch((error) => {
    warnCore('QPM-INIT-001', { what: 'phase:petTeamsSync' }, error);
  });
  await yieldToBrowser();

  // Phase 4: Garden bridge (needed for reminders)
  await startGardenBridge();
  await yieldToBrowser();

  // Phase 4b: Initialize garden filters (needs PIXI and game loaded)
  initializeGardenFilters();
  await yieldToBrowser();

  // Phase 5: Initialize harvest and turtle timer
  initializeHarvestReminder({
    enabled: cfg.harvestReminder.enabled,
    highlightEnabled: cfg.harvestReminder.highlightEnabled,
    toastEnabled: cfg.harvestReminder.toastEnabled,
    minSize: cfg.harvestReminder.minSize,
    selectedMutations: cfg.harvestReminder.selectedMutations,
  });
  initializeTurtleTimer(cfg.turtleTimer);
  await yieldToBrowser();

  // Phase 6: Mutation tracking
  if (areAlertsWipEnabled()) startAlertHub();
  startMutationReminder();
  startMutationTracker();
  startMutationEta();
  if (areAlertsWipEnabled()) {
    startMutationEtaBell();
    startMutationGainTracker();
    startEggReady();
    startCropMaxSize();
    startJournalSeeds();
  }
  await yieldToBrowser();

  // Phase 7: Configure features
  configureHarvestReminder({
    enabled: cfg.harvestReminder.enabled,
    highlightEnabled: cfg.harvestReminder.highlightEnabled,
    toastEnabled: cfg.harvestReminder.toastEnabled,
    minSize: cfg.harvestReminder.minSize,
    selectedMutations: cfg.harvestReminder.selectedMutations,
  });
  configureTurtleTimer(cfg.turtleTimer);
  await yieldToBrowser();

  // Phase 7b: nativeSendObserver starts on-demand via first onNativeSend() call
  startMountStateTracker();

  // Phase 7c: Action guard
  startLocker();
  startAutoStore();
  // superCleanser's capture-phase keydown MUST register before gardenQol's
  // instaAction (which calls stopImmediatePropagation) or it never fires.
  try {
    startSuperCleanser();
  } catch (error) {
    warnCore('QPM-INIT-001', { what: 'phase:superCleanser' }, error);
  }
  startGardenQol();
  await yieldToBrowser();

  // Phase 8: Non-critical features (can load after UI is visible)
  startCropBoostTracker();
  startPetOptimizer();
  startHungerDrain();
  if (areAlertsWipEnabled()) {
    startHungerAlarm();
    startTroughAlarm();
    startChargedReadyAlarm();
    startMaxStrAlarm();
  }
  initTooltipInjection();
  startNativeFeedIntercept();
  await yieldToBrowser();
  startController();
  startShopKeybinds();
  startKeybindDispatcher();
  startMultiStorage();
  startMultiShop();
  startShopRates();
  startStorageValue();
  await yieldToBrowser();
  startStorageValueOverlay();
  startInventoryCapacity();
  startInventoryCapacityOverlay();
  startNpcDialogue();
  if (areAlertsWipEnabled()) {
    startPopupSilencer();
    startForecastWidget();
    startNightfallAlarm();
    startRoomFullAlarm();
  }
  startCamera3d();
  startSpectator();
  try {
    startGameUpdateRefresh();
  } catch (error) {
    warnCore('QPM-INIT-001', { what: 'phase:gameUpdateRefresh' }, error);
  }
  // RiveEngine: started in init(), right after initCatalogLoader, to race
  // ahead of the game's first rive.load(). Texture swapper depends on the
  // engine being initialized — it is, by this phase.
  if (TEXTURE_MANIPULATOR_ENABLED) {
    initTextureSwapper();
    // Expose the gating diagnostic command for catalog↔journal comparison.
    void import('../ui/standalone/textureSwapperWindow/gatingDiagnostic').then(m => m.exposeGatingDiagnosticGlobal());
  }
  await yieldToBrowser();

  // Phase 8b: Stats recorder (subscribes to myDataAtom activity log → stats.ts)
  const { startStatsRecorder } = await import('../store/statsRecorder');
  startStatsRecorder();
  await yieldToBrowser();

  // Phase 9: Expose Aries bridge + register native card view diagnostics
  exposeAriesBridge();
  startNativeCardViewDiagnostics();
  await yieldToBrowser();

  // Phase 10: Battleship idle chat watcher (must run before user opens the
  // panel so incoming challenges auto-open the window).
  const { initBattleship } = await import('../features/battleship');
  initBattleship();
  window.addEventListener('qpm:battleship-incoming-challenge', () => {
    void import('../ui/battleshipWindow').then(({ openBattleshipWindow }) => openBattleshipWindow());
  });
  await yieldToBrowser();

  // Phase 10b: Audio bridge. Deferred import so no cost before this phase.
  // Placed BEFORE Tower Defense so its launch has the SFX catalog ready
  // (or fallback route active) the moment the player opens the minigame.
  const { initAudio } = await import('../audio');
  initAudio();
  await yieldToBrowser();

  // Phase 11: Tower Defense unload guard. No stage/UI init yet — those happen
  // on menu click via launchTowerDefense(). This just installs the
  // beforeunload snapshot save so an in-progress match survives page reload.
  const { initTowerDefense } = await import('../features/towerDefense');
  initTowerDefense();
  await yieldToBrowser();

  // Phase 11b: TD Custom Designs store. Seeds bundled preset scenes and
  // auto-binds them to tower (kind, slot) so custom art renders without user
  // interaction. UI window removed 2026-08-17 — this feature is backend-only.
  try {
    initTDCustomDesigns();
  } catch (error) {
    warnCore('QPM-TDCDINIT-002', { what: 'phase:tdCustomDesigns' }, error);
  }
  await yieldToBrowser();
}
