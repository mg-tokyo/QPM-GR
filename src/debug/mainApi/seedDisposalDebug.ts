import {
  getLastSeedDisposal, isSeedDisposalRunning, listDisposableSeeds, planSeedDisposal, runSeedDisposal, stopSeedDisposal,
} from '../../features/seedDisposal';

/** QPM_DEBUG_API.seedDisposal: the GRD-9.2 engine. `run` spends real seeds (maintainer-approved amounts only). */
export const seedDisposalDebugApi = {
  seedDisposal: {
    rows: () => listDisposableSeeds(),
    /** Read-only: what `run(want)` would pull and throw now, e.g. `plan({ Carrot: 2 })`. */
    plan: (want: Record<string, number>) => planSeedDisposal(want),
    run: (want: Record<string, number>) => runSeedDisposal(want),
    stop: () => stopSeedDisposal(),
    status: () => ({ running: isSeedDisposalRunning(), last: getLastSeedDisposal() }),
  },
};
