/**
 * Custom workloads JSON import, the full lifecycle (issue 148): schema validation, legacy fields, engine integration,
 * input safety, and the round trip through a saved project. Behaviour defined here:
 *  - a missing or non-text name rejects the whole file; any other missing or out-of-range field takes its default and is
 *    reported in `warnings` (it never crashes the import);
 *  - unknown fields are ignored and reported; the legacy `resiliency` field is dropped without a warning;
 *  - a name longer than 100 characters is shortened and reported;
 *  - a workload whose name already exists is added as another group (ids stay unique, nothing is overwritten).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_WORKLOAD_NAME_LENGTH, computeAllCustomWorkloads, parseCustomWorkloadsJson } from '../custom-workloads'
import { suggestPlanningVolumes } from '../planning'
import { createProject, parseProject } from '../../state/project'
import { createSurveyorStore } from '../../state/store'
import type { CustomWorkload } from '../types'

const full = {
  name: 'Full', description: 'all fields', enabled: true, vmCount: 3, vCpusPerVm: 8, memoryPerVmGB: 32,
  osDiskPerVmGB: 100, storageTB: 5, internalMirrorFactor: 2, bandwidthMbps: 500,
}
const parse = (v: unknown) => parseCustomWorkloadsJson(JSON.stringify(v))
const strip = (w: CustomWorkload) => {
  const rest: Partial<CustomWorkload> = { ...w }
  delete rest.id
  return rest
}

describe('schema validation', () => {
  it('imports a minimal payload (name only) with defaults and no warnings', () => {
    const r = parse({ name: 'Min' })
    expect(r.error).toBeNull()
    expect(r.warnings).toEqual([])
    expect(r.workloads[0]).toMatchObject({ vmCount: 1, vCpusPerVm: 4, memoryPerVmGB: 16, osDiskPerVmGB: 200, storageTB: 0, internalMirrorFactor: 1, enabled: true })
  })
  it('imports a full payload unchanged and without warnings', () => {
    const r = parse(full)
    expect(r.warnings).toEqual([])
    expect(strip(r.workloads[0])).toEqual(full)
  })
  it.each([[{}], [{ name: '' }], [{ name: 7 }]])('rejects a payload with no usable name: %j', (p) => {
    const r = parse(p)
    expect(r.error).toMatch(/name/)
    expect(r.workloads).toEqual([])
  })
  it.each(['vmCount', 'vCpusPerVm', 'memoryPerVmGB'])('a missing %s takes its default without a warning', (f) => {
    const rest: Record<string, unknown> = { ...full }
    delete rest[f]
    expect(parse(rest).warnings).toEqual([])
  })
  it('names the field when a value is out of range and uses the default', () => {
    const r = parse({ ...full, internalMirrorFactor: 5, osDiskPerVmGB: -1 })
    expect(r.workloads[0].internalMirrorFactor).toBe(1)
    expect(r.workloads[0].osDiskPerVmGB).toBe(200)
    expect(r.warnings.join(' ')).toMatch(/internalMirrorFactor must be a number from 1 to 4/)
    expect(r.warnings.join(' ')).toMatch(/osDiskPerVmGB must be a number 0 or more/)
  })
  it.each([0.5, 5, 100])('rejects internalMirrorFactor %s', (v) => {
    expect(parse({ ...full, internalMirrorFactor: v }).workloads[0].internalMirrorFactor).toBe(1)
  })
  it.each([1, 2, 3, 4])('accepts internalMirrorFactor %s', (v) => {
    expect(parse({ ...full, internalMirrorFactor: v }).workloads[0].internalMirrorFactor).toBe(v)
  })
  it('ignores unknown fields and says so', () => {
    const r = parse({ ...full, colour: 'blue', owner: 'x' })
    expect(r.workloads[0]).not.toHaveProperty('colour')
    expect(r.warnings.join(' ')).toMatch(/ignored unknown fields colour, owner/)
  })
  it('imports enabled: false as a disabled workload', () => {
    expect(parse({ ...full, enabled: false }).workloads[0].enabled).toBe(false)
  })
})

describe('legacy fields', () => {
  it('drops the removed resiliency field without a warning or an error', () => {
    const r = parse({ ...full, resiliency: 'three-way-mirror' })
    expect(r.error).toBeNull()
    expect(r.warnings).toEqual([])
    expect(r.workloads[0]).not.toHaveProperty('resiliency')
  })
  it('opens a pre-2.0 payload that only has the old fields', () => {
    const r = parse({ name: 'Old', vmCount: 2, resiliency: 'two-way-mirror', storageTB: 1 })
    expect(r.error).toBeNull()
    expect(r.workloads[0]).toMatchObject({ vmCount: 2, storageTB: 1 })
  })
})

describe('lists and duplicates', () => {
  it('imports an array of workloads, each with its own id', () => {
    const r = parse([full, { ...full, name: 'Second' }])
    expect(r.imported).toBe(2)
    expect(new Set(r.workloads.map((w) => w.id)).size).toBe(2)
  })
  it('keeps two workloads with the same name as two groups', () => {
    const r = parse([full, full])
    expect(r.workloads.map((w) => w.name)).toEqual(['Full', 'Full'])
    expect(r.workloads[0].id).not.toBe(r.workloads[1].id)
  })
  it('reports non-JSON input as a parse error, never throws', () => {
    expect(parseCustomWorkloadsJson('not json {').error).toMatch(/Invalid JSON/)
    expect(parseCustomWorkloadsJson('').error).toMatch(/Invalid JSON/)
  })
})

describe('input safety', () => {
  it('keeps markup in a name as plain text (React escapes it on screen)', () => {
    const name = '<img src=x onerror=alert(1)>'
    expect(parse({ ...full, name }).workloads[0].name).toBe(name)
  })
  it('shortens an extremely long name and reports it', () => {
    const r = parse({ ...full, name: 'x'.repeat(5000) })
    expect(r.workloads[0].name).toHaveLength(MAX_WORKLOAD_NAME_LENGTH)
    expect(r.warnings.join(' ')).toMatch(/name shortened/)
  })
  it('handles 1000 VMs without overflow', () => {
    const t = computeAllCustomWorkloads(parse({ ...full, vmCount: 1000 }).workloads)
    expect(t.totalVCpus).toBe(8000)
    expect(t.totalMemoryGB).toBe(32000)
    expect(Number.isFinite(t.totalStorageTB)).toBe(true)
  })
})

describe('engine integration', () => {
  it('internalMirrorFactor 2 doubles the data footprint', () => {
    const one = computeAllCustomWorkloads(parse({ ...full, vmCount: 1, osDiskPerVmGB: 0, internalMirrorFactor: 1 }).workloads)
    const two = computeAllCustomWorkloads(parse({ ...full, vmCount: 1, osDiskPerVmGB: 0, internalMirrorFactor: 2 }).workloads)
    expect(two.totalStorageTB).toBe(one.totalStorageTB * 2)
  })
  it('a disabled workload adds nothing to the totals', () => {
    expect(computeAllCustomWorkloads(parse({ ...full, enabled: false }).workloads)).toEqual({ totalVCpus: 0, totalMemoryGB: 0, totalStorageTB: 0 })
  })
  it('a disabled workload and a workload with no storage produce no volumes', () => {
    const store = createSurveyorStore('import-test-volumes')
    const base = { ...store.getState(), volumes: [] }
    const off = suggestPlanningVolumes({ ...base, customWorkloads: parse({ ...full, enabled: false }).workloads })
    const none = suggestPlanningVolumes({ ...base, customWorkloads: parse({ ...full, osDiskPerVmGB: 0, storageTB: 0 }).workloads })
    const on = suggestPlanningVolumes({ ...base, customWorkloads: parse(full).workloads })
    expect(on.filter((v) => v.source.toLowerCase().includes('custom')).length).toBeGreaterThan(0)
    expect(off.filter((v) => v.source.toLowerCase().includes('custom'))).toEqual([])
    expect(none.filter((v) => v.source.toLowerCase().includes('custom'))).toEqual([])
  })
})

describe('round trip', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('export then import gives the same workloads', () => {
    const first = parse([full, { ...full, name: 'B', enabled: false }]).workloads
    const again = parseCustomWorkloadsJson(JSON.stringify(first.map(strip)))
    expect(again.warnings).toEqual([])
    expect(again.workloads.map(strip)).toEqual(first.map(strip))
  })
  it('survives a saved project', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
    const store = createSurveyorStore('import-test-project')
    for (const w of parse([full, { ...full, name: 'B' }]).workloads) store.getState().addCustomWorkload(w)
    const parsed = parseProject(JSON.stringify(createProject(store.getState(), 'wl')))
    expect(parsed.inputs.customWorkloads).toEqual(store.getState().customWorkloads)
  })
})
