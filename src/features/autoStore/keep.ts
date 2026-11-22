// GRD-2.5 keep-in-bag list: which stacks can be kept and how a stored entry reads back.

import { refKey } from '../../store/bagRoom';
import type { Snapshot, StackRef } from './plan';

export interface KeepCandidate extends StackRef {
  readonly key: string;
  readonly inBag: boolean;
}

/** Storage id → stacks it holds, storages without a stack left out (D2: nothing else is ever moved). */
export function keepCandidates(snapshot: Snapshot): Map<string, KeepCandidate[]> {
  const out = new Map<string, KeepCandidate[]>();
  for (const [storageId, counts] of snapshot.storages) {
    const list: KeepCandidate[] = [];
    for (const key of counts.keys()) {
      const ref = snapshot.refs.get(key);
      if (!ref) continue;
      list.push({ itemType: ref.itemType, itemId: ref.itemId, key, inBag: (snapshot.bag.get(key) ?? 0) > 0 });
    }
    if (list.length > 0) out.set(storageId, list);
  }
  return out;
}

/** Inverse of `refKey` for a keep entry; the kind id may itself contain ':'. */
export function parseKeepEntry(entry: string): StackRef | null {
  const at = entry.indexOf(':');
  if (at <= 0 || at === entry.length - 1) return null;
  const ref = { itemType: entry.slice(0, at), itemId: entry.slice(at + 1) };
  return refKey(ref.itemType, ref.itemId) === entry ? ref : null;
}
