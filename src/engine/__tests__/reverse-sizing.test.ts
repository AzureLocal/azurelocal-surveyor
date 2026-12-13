import { describe, expect, it } from 'vitest'
import { sizeHardware, TIER_HEADROOM, type ReverseSizingConstraints } from '../reverse-sizing'
import { computeCapacity } from '../capacity'
import { computeCompute } from '../compute'
import { platformRuleIssues } from '../hardware'

const base: ReverseSizingConstraints = { minNodes: 2, maxNodes: 16, drive: 'nvme', vCpuOversubscriptionRatio: 4, nPlusOne: true }
const req = { vCpus: 400, memoryGB: 3000, usableStorageTB: 30 }

describe('reverse sizing (issue 140)', () => {
  it('returns minimum, recommended and scaled-up options that each satisfy the requirement in the planner engine', () => {
    const r = sizeHardware(req, base)
    expect(r.error).toBeNull()
    expect(r.options.map((o) => o.tier)).toEqual(['minimum', 'recommended', 'scaled-up'])
    for (const o of r.options) {
      const grow = 1 + TIER_HEADROOM[o.tier] / 100
      expect(computeCapacity(o.hardware, o.advanced).effectiveUsableTB).toBeGreaterThanOrEqual(req.usableStorageTB * grow)
      const c = computeCompute(o.hardware, o.advanced)
      expect(c.usableVCpusN1).toBeGreaterThanOrEqual(req.vCpus * grow)
      expect(c.usableMemoryGBN1).toBeGreaterThanOrEqual(req.memoryGB * grow)
      expect(platformRuleIssues(o.hardware).filter((i) => i.severity === 'error')).toEqual([])
      expect(o.capacity.headroomUsableTB).toBeGreaterThanOrEqual(0)
    }
  })

  it('more headroom never needs less hardware', () => {
    const [min, rec, up] = sizeHardware(req, base).options
    expect(rec.hardware.nodeCount).toBeGreaterThanOrEqual(min.hardware.nodeCount)
    expect(up.hardware.nodeCount).toBeGreaterThanOrEqual(rec.hardware.nodeCount)
    expect(up.capacity.effectiveUsableTB).toBeGreaterThanOrEqual(min.capacity.effectiveUsableTB)
  })

  it('stays inside the node range', () => {
    for (const o of sizeHardware(req, { ...base, minNodes: 4, maxNodes: 6 }).options) {
      expect(o.hardware.nodeCount).toBeGreaterThanOrEqual(4)
      expect(o.hardware.nodeCount).toBeLessThanOrEqual(6)
    }
  })

  it('a small requirement fits the smallest cluster, two-way mirror on two machines', () => {
    const o = sizeHardware({ vCpus: 20, memoryGB: 100, usableStorageTB: 2 }, base).options[0]
    expect(o.hardware.nodeCount).toBe(2)
    expect(o.resiliency).toBe('two-way-mirror')
  })

  it('an explicit resiliency is honoured and rules out node counts that cannot run it', () => {
    const r = sizeHardware(req, { ...base, resiliency: 'three-way-mirror' })
    for (const o of r.options) {
      expect(o.resiliency).toBe('three-way-mirror')
      expect(o.hardware.nodeCount).toBeGreaterThanOrEqual(3)
    }
  })

  it('a single machine has no N+1 and no cache', () => {
    const o = sizeHardware({ vCpus: 20, memoryGB: 100, usableStorageTB: 2 }, { ...base, minNodes: 1, maxNodes: 1 }).options[0]
    expect(o.compute.basis).toBe('all machines')
    expect(o.hardware.cacheDrivesPerNode).toBe(0)
  })

  it('HDD capacity comes with a flash cache and at least four capacity drives', () => {
    const o = sizeHardware({ vCpus: 40, memoryGB: 200, usableStorageTB: 50 }, { ...base, drive: 'hdd' }).options[0]
    expect(o.hardware.capacityMediaType).toBe('hdd')
    expect(o.hardware.cacheMediaType).toBe('nvme')
    expect(o.hardware.capacityDrivesPerNode).toBeGreaterThanOrEqual(4)
  })

  it('says why when nothing fits, and rejects bad input', () => {
    const huge = sizeHardware({ vCpus: 1e6, memoryGB: 1e7, usableStorageTB: 1e5 }, base)
    expect(huge.options).toEqual([])
    expect(huge.notes).toHaveLength(3)
    expect(sizeHardware({ vCpus: 0, memoryGB: 0, usableStorageTB: 0 }, base).error).toMatch(/at least one requirement/)
    expect(sizeHardware(req, { ...base, minNodes: 8, maxNodes: 4 }).error).toMatch(/node range/)
    expect(sizeHardware({ ...req, vCpus: NaN }, base).error).toMatch(/numbers/)
  })
})
