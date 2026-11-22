// src/ui/sections/protectionSection.ts — Protection (Locker)
// Inventory Capacity and Reserve are now inside the Locker's Garden QOL tab.

import { t } from '../../i18n';
import { windowLog } from '../core/modalWindow';

export function createProtectionSection(): { element: HTMLElement; cleanup: () => void } {
  const cleanups: Array<() => void> = [];
  let disposed = false;

  const container = document.createElement('div');
  container.style.cssText = 'display:flex;flex-direction:column;gap:16px;';

  const locksContent = document.createElement('div');
  locksContent.style.cssText = 'min-height:60px;';
  container.appendChild(locksContent);

  (async () => {
    try {
      const { createLockerSection } = await import('../locker/lockerSection');
      if (disposed) return;
      const locker = createLockerSection();
      cleanups.push(locker.cleanup);
      locksContent.appendChild(locker.element);
    } catch (err) {
      windowLog.warn('QPM-UI-002', { what: 'protection:loadLocker' }, err);
      locksContent.textContent = `${t('common.loadError')}`;
    }
  })();

  return {
    element: container,
    cleanup: () => { disposed = true; cleanups.forEach(fn => fn()); cleanups.length = 0; },
  };
}
