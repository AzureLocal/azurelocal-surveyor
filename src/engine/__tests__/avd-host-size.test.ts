/**
 * AVD session host size (#158): vCPU and memory per host, users per host or host count, and the FSLogix storage placement.
 */
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import schemaText from '../../../docs/reference/sizing-handoff.schema.json?raw'
import { createSizingHandoff } from '../../exporters/sizing-handoff'
import { generateMarkdown } from '../../exporters/markdown'
import { normalizePersistedState, useSurveyorStore } from '../../state/store'
import { computeAvd } from '../avd'
import { createDefaultAvdPool } from '../avd-pools'
import { assessHardwareFit } from '../fit'
import { computePlanning } from '../planning'
import type { AvdHostPool, AvdInputs } from '../types'

const validate = new Ajv2020({ allErrors: true, strict: false, validateFormats: false }).compile(JSON.parse(schemaText))
const pool = (patch: Partial<AvdHostPool> = {}): AvdHostPool => ({ ...createDefaultAvdPool(1), id: 'p1', totalUsers: 160, concurrentUsers: 0, ...patch })
const avdOf = (...pools: AvdHostPool[]): AvdInputs => ({ ...useSurveyorStore.getState().avd, pools })
const one = (patch: Partial<AvdHostPool> = {}) => computeAvd(avdOf(pool(patch))).pools[0]

describe('session host size', () => {
  it('keeps 4 vCPU / 16 GiB and 8 users per host as the default', () => {
    const r = one()
    expect(r).toMatchObject({ vCpusPerHost: 4, memoryPerHostGB: 16, usersPerHost: 8, sessionHostCount: 20, customHostSize: false, hostSizingMode: 'users-per-host', densityExceeded: false })
    expect(r.totalVCpus).toBe(80)
    expect(r.totalMemoryGB).toBe(320)
  })
  it('uses an entered vCPU and memory and derives the users per host from them', () => {
    const r = one({ sessionHostVCpus: 16, sessionHostMemoryGB: 64 })
    expect(r).toMatchObject({ vCpusPerHost: 16, memoryPerHostGB: 64, usersPerHost: 32, sessionHostCount: 5, customHostSize: true })
    expect(r.totalVCpus).toBe(80)
    expect(r.totalMemoryGB).toBe(320)
  })
  it('lets the smaller of CPU and memory limit the density', () => {
    const r = one({ sessionHostVCpus: 16, sessionHostMemoryGB: 16 })
    expect(r).toMatchObject({ usersPerHost: 8, sessionHostCount: 20, limitingFactor: 'preset' })
    expect(r.cpuLimitedUsersPerHost).toBe(32)
    expect(r.ramLimitedUsersPerHost).toBe(8)
  })
  it('takes an entered users per host over the derived one', () => {
    expect(one({ usersPerHostInput: 10 })).toMatchObject({ usersPerHost: 10, sessionHostCount: 16 })
  })
  it('sizes by an entered host count, a few large hosts', () => {
    const r = one({ hostSizingMode: 'host-count', sessionHostCountInput: 4, sessionHostVCpus: 32, sessionHostMemoryGB: 128 })
    expect(r).toMatchObject({ sessionHostCount: 4, usersPerHost: 40, vCpusPerHost: 32, memoryPerHostGB: 128, hostSizingMode: 'host-count', densityExceeded: false })
    expect(r.totalVCpus).toBe(128)
    expect(r.totalMemoryGB).toBe(512)
  })
  it('flags a host count that packs more users than the host size carries', () => {
    const r = one({ hostSizingMode: 'host-count', sessionHostCountInput: 5 })
    expect(r).toMatchObject({ usersPerHost: 32, densityExceeded: true, limitingFactor: 'cpu' })
  })
  it('single-session pools ignore users per host', () => {
    expect(one({ multiSession: false, totalUsers: 12, usersPerHostInput: 6, sessionHostVCpus: 8, sessionHostMemoryGB: 32 })).toMatchObject({ usersPerHost: 1, sessionHostCount: 12 })
  })
  it('the Advanced session host override still wins for a single pool', () => {
    const r = computeAvd(avdOf(pool({ hostSizingMode: 'host-count', sessionHostCountInput: 4 })), { avdSessionHostsNeeded: 7 }).pools[0]
    expect(r.sessionHostCount).toBe(7)
  })
  it('an older pool without the new fields behaves as before', () => {
    const old = normalizePersistedState({ avd: { pools: [{ id: 'a', name: 'Old', totalUsers: 100, workloadType: 'heavy', multiSession: true, profileStorageLocation: 'sofs' }] } }).avd.pools[0]
    expect(old.sessionHostVCpus).toBeUndefined()
    expect(computeAvd({ ...useSurveyorStore.getState().avd, pools: [old] }).pools[0]).toMatchObject({ vCpusPerHost: 8, memoryPerHostGB: 32, usersPerHost: 4, sessionHostCount: 25 })
  })
})

describe('FSLogix storage placement', () => {
  it('offers a cluster volume that counts on the cluster without a SOFS link', () => {
    const avd = avdOf(pool({ profileStorageLocation: 'cluster-volume' }))
    const r = computeAvd(avd).pools[0]
    expect(r.externalizedStorageTB).toBe(0)
    expect(r.totalStorageTB).toBeGreaterThan(r.totalOsStorageTB)
    expect(computeAvd(avd).sofsLinkedUserCount).toBe(0)
    const sofs = computeAvd(avdOf(pool({ profileStorageLocation: 'sofs' }))).pools[0]
    expect(sofs.totalStorageTB).toBe(r.totalStorageTB)
  })
  it('keeps Azure Files and external storage off the cluster', () => {
    for (const profileStorageLocation of ['azure-files', 'external'] as const) {
      const r = computeAvd(avdOf(pool({ profileStorageLocation }))).pools[0]
      expect(r.totalStorageTB).toBe(r.totalOsStorageTB)
      expect(r.externalizedStorageTB).toBeGreaterThan(0)
    }
  })
})

describe('fit check and handoff use the chosen size', () => {
  const state = (patch: Partial<AvdHostPool>) => ({ ...useSurveyorStore.getState(), avdEnabled: true, avd: avdOf(pool(patch)) })
  it('plans demand from the chosen size', () => {
    const totals = computePlanning(state({ sessionHostVCpus: 16, sessionHostMemoryGB: 64, hostSizingMode: 'host-count', sessionHostCountInput: 3 })).workloadTotals
    const preset = computePlanning(state({})).workloadTotals
    expect(totals.totalVCpus).toBeLessThan(preset.totalVCpus)
    expect(computePlanning(state({ sessionHostVCpus: 16, sessionHostMemoryGB: 64, hostSizingMode: 'host-count', sessionHostCountInput: 3 })).avd.totalVCpus).toBe(48)
  })
  it('writes the chosen size into the handoff workload totals', () => {
    const base = createSizingHandoff(state({}), new Date('2026-12-01T00:00:00Z'))
    const big = createSizingHandoff(state({ hostSizingMode: 'host-count', sessionHostCountInput: 2, sessionHostVCpus: 16, sessionHostMemoryGB: 64 }), new Date('2026-12-01T00:00:00Z'))
    expect(big.sizing.workload_vcpus - base.sizing.workload_vcpus).toBe(32 - 80)
    expect(big.sizing.workload_memory_gb - base.sizing.workload_memory_gb).toBe(128 - 320)
    expect(validate(big), JSON.stringify(validate.errors)).toBe(true)
  })
  it('fails the fit when a session host is bigger than one machine', () => {
    const s = state({ hostSizingMode: 'host-count', sessionHostCountInput: 2, sessionHostVCpus: 8, sessionHostMemoryGB: 4096 })
    const fit = assessHardwareFit(s)
    expect(fit.current.errors.some(e => /session host is larger than one machine/.test(e))).toBe(true)
    expect(fit.current.fits).toBe(false)
    expect(assessHardwareFit(state({})).current.errors.some(e => /session host is larger/.test(e))).toBe(false)
  })
  it('the report names the host size', () => {
    expect(generateMarkdown(state({ sessionHostVCpus: 16, sessionHostMemoryGB: 64 }))).toContain('| Session host size | 16 vCPU / 64 GiB (entered;')
  })
})
