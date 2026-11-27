import { isJournalCameraInBag, planLogAll, runJournalLogAll, stopJournalLogAll } from '../../features/journal/logAll';
import { getJournalSubjects, isJournalSubjectRipe } from '../../features/journal/photoSubjects';
import { sendRoomAction } from '../../websocket/api';
import type { LogItemTarget } from '../../websocket/validation';

// Writes the real journal. Under the fixture only fixture-owned subjects pass (src/debug/fixture/rules.ts).
async function one(target: LogItemTarget) {
  const sent = sendRoomAction('LogItem', { target });
  if (!sent.ok) return { sent: sent.reason ?? 'refused' };
  if (!sent.awaitResult) return { sent: 'ok', reply: 'none (legacy transport, no server answer)' };
  try {
    const result = await sent.awaitResult();
    // An accepted LogItem carries `payload {journalType, speciesId, variants}` (beta messages.ts:1446-1456).
    const payload = (result as unknown as Record<string, unknown>).payload ?? null;
    return { sent: 'ok', reply: result.ok ? 'ok' : String(result.code ?? 'rejected'), payload };
  } catch {
    return { sent: 'ok', reply: 'timeout (outcome unknown)' };
  }
}

/** Read-only: what the Camera could log now (DAT-1.2), counted by kind, plus the full list. */
function list() {
  const subjects = getJournalSubjects();
  const now = Date.now();
  const byKind: Record<string, number> = {};
  for (const s of subjects) byKind[s.kind] = (byKind[s.kind] ?? 0) + 1;
  return { count: subjects.length, ripe: subjects.filter((s) => isJournalSubjectRipe(s, now)).length, byKind, subjects };
}

/** Dry run: what Log all would send now and whether the Camera gate passes; sends nothing. */
function plan() {
  const subjects = planLogAll(getJournalSubjects(), Date.now());
  return { cameraInBag: isJournalCameraInBag(), count: subjects.length, targets: subjects.map((s) => ({ species: s.species, target: s.target })) };
}

/** QPM_DEBUG_API.journalLog: DAT-1.1 one-subject test, DAT-1.2 list, DAT-1.3 plan / all (writes the journal) / stop. */
export const journalLogDebugApi = {
  journalLog: { one, list, plan, all: runJournalLogAll, stop: stopJournalLogAll },
};
