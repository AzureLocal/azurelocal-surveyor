import { migratePersistedState, normalizePersistedState } from './store'

/** localStorage keys of the two plans (Workload Planning, Storage Sizing). */
export const PLAN_STORAGE_KEYS = ['surveyor-state', 'surveyor-storage-state'] as const
/** sessionStorage key: the choice made on this visit (tab session), so the prompt is not repeated. */
export const VISIT_CHOICE_KEY = 'surveyor-returning-visit-choice'
export const PLAN_STORE_VERSION = 11

export type VisitChoice = 'keep' | 'fresh'
type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Fields that are not settings the user changed (a name and purpose are present even in a default plan). */
const IGNORED = ['planName', 'planningPurpose']

function comparable(state: unknown): string {
  const slice: Record<string, unknown> = { ...normalizePersistedState(state) }
  for (const key of IGNORED) delete slice[key]
  // Generated ids (for example the default AVD pool) differ on every call; they are not user settings.
  return JSON.stringify(slice, (key, value) => key === 'id' ? undefined : value)
}

/** True when the stored plan under `key` holds anything different from a default plan. Never throws, never writes. */
export function hasSavedSettings(storage: ReadableStorage, key: string): boolean {
  try {
    const raw = storage.getItem(key)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { state?: unknown, version?: unknown }
    if (!parsed || typeof parsed !== 'object' || parsed.state === undefined || parsed.state === null) return false
    const version = typeof parsed.version === 'number' ? parsed.version : PLAN_STORE_VERSION
    const migrated = migratePersistedState(parsed.state, version)
    return comparable(migrated) !== comparable({})
  } catch {
    return false
  }
}

export function anySavedSettings(storage: ReadableStorage, keys: readonly string[] = PLAN_STORAGE_KEYS): boolean {
  return keys.some(key => hasSavedSettings(storage, key))
}

export function readVisitChoice(session: ReadableStorage): VisitChoice | null {
  try {
    const value = session.getItem(VISIT_CHOICE_KEY)
    return value === 'keep' || value === 'fresh' ? value : null
  } catch {
    return null
  }
}

export function rememberVisitChoice(session: WritableStorage, choice: VisitChoice): void {
  try { session.setItem(VISIT_CHOICE_KEY, choice) } catch { /* storage blocked: the prompt may show again, nothing is lost */ }
}

/** The prompt shows only when settings are saved and no choice was made on this visit. */
export function shouldPrompt(local: ReadableStorage, session: ReadableStorage): boolean {
  return readVisitChoice(session) === null && anySavedSettings(local)
}
