import { describe, expect, it } from 'vitest'
import { normalizePersistedState } from './store'
import { anySavedSettings, hasSavedSettings, readVisitChoice, rememberVisitChoice, shouldPrompt, VISIT_CHOICE_KEY } from './returning-visit'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
    data,
  }
}
const saved = (state: unknown, version = 11) => JSON.stringify({ state, version })
const defaults = normalizePersistedState({})
const changed = { ...defaults, hardware: { ...defaults.hardware, nodes: 7 } }

describe('returning visit: saved settings detection', () => {
  it('is false for an empty store, bad JSON and a stored default plan', () => {
    expect(hasSavedSettings(memory(), 'surveyor-state')).toBe(false)
    expect(hasSavedSettings(memory({ k: '{not json' }), 'k')).toBe(false)
    expect(hasSavedSettings(memory({ k: 'null' }), 'k')).toBe(false)
    expect(hasSavedSettings(memory({ k: saved({ ...defaults, planName: 'Azure Local plan' }) }), 'k')).toBe(false)
  })
  it('ignores only the plan name and purpose', () => {
    expect(hasSavedSettings(memory({ k: saved({ ...defaults, planName: 'Renamed', planningPurpose: 'existing' }) }), 'k')).toBe(false)
  })
  it('is true when a setting differs from the default', () => {
    expect(hasSavedSettings(memory({ k: saved(changed) }), 'k')).toBe(true)
  })
  it('is true for an older plan version that migrates', () => {
    expect(hasSavedSettings(memory({ k: saved(changed, 10) }), 'k')).toBe(true)
  })
  it('never throws when storage throws', () => {
    expect(hasSavedSettings({ getItem: () => { throw new Error('blocked') } }, 'k')).toBe(false)
  })
  it('checks both plan keys', () => {
    expect(anySavedSettings(memory({ 'surveyor-storage-state': saved(changed) }))).toBe(true)
    expect(anySavedSettings(memory())).toBe(false)
  })
  it('does not write or delete anything while detecting', () => {
    const local = memory({ 'surveyor-state': saved(changed) })
    const before = [...local.data.entries()]
    shouldPrompt(local, memory())
    expect([...local.data.entries()]).toEqual(before)
  })
})

describe('returning visit: choice for this visit only', () => {
  it('prompts with saved settings and no choice', () => {
    expect(shouldPrompt(memory({ 'surveyor-state': saved(changed) }), memory())).toBe(true)
  })
  it('does not prompt without saved settings', () => {
    expect(shouldPrompt(memory(), memory())).toBe(false)
  })
  it('does not prompt again after keep or fresh in the same visit', () => {
    const local = memory({ 'surveyor-state': saved(changed) })
    for (const choice of ['keep', 'fresh'] as const) {
      const session = memory()
      rememberVisitChoice(session, choice)
      expect(readVisitChoice(session)).toBe(choice)
      expect(shouldPrompt(local, session)).toBe(false)
    }
  })
  it('a new visit (empty session storage) prompts again', () => {
    expect(shouldPrompt(memory({ 'surveyor-state': saved(changed) }), memory())).toBe(true)
  })
  it('ignores an unknown stored choice and survives blocked storage', () => {
    expect(readVisitChoice(memory({ [VISIT_CHOICE_KEY]: 'maybe' }))).toBeNull()
    expect(() => rememberVisitChoice({ getItem: () => null, setItem: () => { throw new Error('blocked') } }, 'keep')).not.toThrow()
  })
})
