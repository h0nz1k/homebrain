import type { ConnectionLike } from '@homebrain/ha-client';

/**
 * „Vysát, potom vytřít“ as two runs (#277): what the panel shows about a robot's waiting mop
 * phase (`homebrain/robots/history` → `two_phase`) and the „Zrušit vytírání“ command. The
 * integration decides when phase 2 starts or is cancelled; this module only parses, words and
 * sends the cancel. It never starts anything.
 */
export type TwoPhaseState =
  { state: 'vacuum' | 'waiting' } | { state: 'cancelled'; reason: string; at: string };

export const TWO_PHASE_PENDING_LABEL = 'Potom vytře';
export const TWO_PHASE_CANCEL_LABEL = 'Zrušit vytírání';

/** One short sentence per automatic cancel reason (backend `two_phase.REASONS`). */
const CANCEL_TEXT: Record<string, string> = {
  ended_early: 'Vytírání zrušeno – vysávání skončilo předčasně.',
  started_elsewhere: 'Vytírání zrušeno – robot mezitím spustil jiný úklid.',
  robot_error: 'Vytírání zrušeno – robot hlásí chybu.',
  dock_error: 'Vytírání zrušeno – dok hlásí chybu.',
  completion_unknown: 'Vytírání zrušeno – nešlo ověřit, že vysávání doběhlo.',
  expired: 'Vytírání zrušeno – od vysávání uplynuly víc než 4 hodiny.',
  timeout: 'Vytírání zrušeno – vysávání trvalo příliš dlouho.',
  quiet_hours: 'Vytírání zrušeno – spadlo by do nočního klidu.',
  restart: 'Vytírání zrušeno – Home Assistant se při spouštění restartoval.',
  mop_start_failed: 'Vytírání se nepodařilo spustit.',
  new_start_failed: 'Vytírání zrušeno – nový úklid se nepodařilo spustit.',
  stopped_elsewhere: 'Vytírání zrušeno – úklid zastavil někdo mimo HomeBrain.',
  paused: 'Vytírání zrušeno – po pozastavení už robot nevytře.',
};

export function twoPhaseCancelText(reason: string): string {
  return CANCEL_TEXT[reason] ?? 'Vytírání bylo zrušeno.';
}

export function parseTwoPhase(raw: unknown): TwoPhaseState | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (value.state === 'vacuum' || value.state === 'waiting') return { state: value.state };
  if (value.state === 'cancelled' && typeof value.reason === 'string')
    return {
      state: 'cancelled',
      reason: value.reason,
      at: typeof value.at === 'string' ? value.at : '',
    };
  return null;
}

/** Drop the waiting mop phase (`user` = „Zrušit vytírání“, `stop` = sent to the dock). */
export async function cancelTwoPhase(
  connection: ConnectionLike,
  slot: number,
  reason: 'user' | 'stop' = 'user',
): Promise<boolean> {
  const res = await connection.sendMessagePromise<{ cancelled?: boolean }>({
    type: 'homebrain/robots/two_phase/cancel',
    slot,
    reason,
  } as { type: string });
  return res?.cancelled === true;
}
