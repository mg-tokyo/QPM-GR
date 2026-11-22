import {
  createPlannerMemory, getAutoStoreSettings, getAutoStoreStatus, liveContext, planPass, readLiveSnapshot,
  setAutoStoreEnabled, type Snapshot,
} from '../../features/autoStore';

let marked: Snapshot | null = null;

/** QPM_DEBUG_API.autoStore: planner probe (`mark`/`plan`, read-only) and the runner's switch and status. */
export const autoStoreDebugApi = {
  autoStore: {
    /** Baseline `plan()` compares against. */
    mark: () => {
      marked = readLiveSnapshot();
      return marked ? { marked: true, bagStacks: marked.bag.size, storages: [...marked.storages.keys()] } : { marked: false };
    },
    /** What one pass would store now against the mark, restock claims included. Sends nothing. */
    plan: () => {
      const now = readLiveSnapshot();
      if (!marked || !now) return { error: marked ? 'inventory not loaded' : 'call autoStore.mark() first' };
      const result = planPass(marked, now, createPlannerMemory(), liveContext(Date.now()));
      return { settings: getAutoStoreSettings(), moves: result.moves, skips: result.skips };
    },
    status: () => ({ settings: getAutoStoreSettings(), runner: getAutoStoreStatus() }),
    /** The master switch the card will own (2.4). On = the runner stores new arrivals for real. */
    setEnabled: (on: boolean) => {
      setAutoStoreEnabled(on === true);
      return getAutoStoreStatus();
    },
  },
};
