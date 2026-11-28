import type { LogEvent } from "../intraop-types"

/**
 * A CPR that was started without the arrest being logged still is an arrest (10.9.0).
 *
 * The arrest card, its 2-minute rhythm check and its adrenaline timer hang from the "Cardiac arrest" complication. A
 * clinician who logs "CPR started" first, because compressions are what the hands are doing, got no card at all. Here
 * such a CPR gets an arrest of its own, at the same time, for the cards and timers to read: not stored in the record and
 * not added to the chart, only present in the log those two are given. Its id is fixed by the CPR event, so an answer given
 * to its card ("Done", "Not now") keeps pointing at it.
 *
 * It is only made when no arrest is open: a "Cardiac arrest" already logged and not yet ended by ROSC or death covers
 * every CPR after it, and a CPR again after ROSC is a new arrest.
 */
export const IMPLIED_ARREST_PREFIX = "implied-arrest:"

const ARREST = "Cardiac arrest"
const ENDS = new Set(["ROSC", "Death (exitus letalis)"])
const isArrest = (event: LogEvent) => (event.type === "complication" || event.type === "clinical_event") && event.label === ARREST

export function withImpliedArrest(log: readonly LogEvent[]): LogEvent[] {
  const ordered = [...log].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
  let open = false
  const implied: LogEvent[] = []
  for (const event of ordered) {
    if (isArrest(event)) open = true
    else if (event.type === "clinical_event" && event.label != null && ENDS.has(event.label)) open = false
    else if (event.type === "clinical_event" && event.label === "CPR started" && !open) {
      implied.push({ id: `${IMPLIED_ARREST_PREFIX}${event.id}`, ts: event.ts, type: "complication", label: ARREST } as LogEvent)
      open = true
    }
  }
  return implied.length === 0 ? [...log] : [...log, ...implied]
}
