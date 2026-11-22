import { registerSendPreflight, clearSendPreflight } from '../../websocket/api';
import { lockerPreflight, startNativeHook, stopNativeHook } from './guard';
import { startGameLockSync, stopGameLockSync } from './gameLock/service';

let running = false;

export function startLocker(): void {
  if (running) return;
  running = true;
  registerSendPreflight(lockerPreflight);
  startNativeHook();
  startGameLockSync();
}

export function stopLocker(): void {
  if (!running) return;
  running = false;
  stopGameLockSync();
  clearSendPreflight();
  stopNativeHook();
}

export function isLockerRunning(): boolean {
  return running;
}

export { getLockerConfig, updateLockerConfig, resetLockerConfig, subscribeLockerConfig } from './state';
export type { LockerConfig, GuardResult } from './types';
export { planGameLocks, slotLockId, wantsGameLock } from './gameLock/plan';
export type { GameLockPlan, GameLockTarget } from './gameLock/plan';
export { loadOwned as loadGameLockOwned, getReleased as getGameLockReleased } from './gameLock/record';
export { getGameLockCount, getGameLockStatus, onGameLockCountChange } from './gameLock/service';
