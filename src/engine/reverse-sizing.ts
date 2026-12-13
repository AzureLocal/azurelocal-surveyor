/**
 * Reverse sizing (issue 140): given what has to run, find the hardware to buy.
 *
 * Pure and standalone. It does not read or write the planner state. Every candidate is checked with the same engine the
 * planner uses (computeCapacity for the pool, computeCompute for vCPUs and memory with one machine down, and the platform
 * rules for drive counts and cache), so a result here is a result the planner agrees with when it is opened pre-filled.
 */
import type { AdvancedSettings, CapacityResult, HardwareInputs, ResiliencyType } from './types'
import { DEFAULT_ADVANCED_SETTINGS } from './types'
import { clampResiliency, computeCapacity, minNodesForResiliency } from './capacity'
import { computeCompute } from './compute'
import { platformRuleIssues } from './hardware'

export type DrivePreference = 'nvme' | 'ssd' | 'hdd'

export interface ReverseSizingRequirements {
  /** Virtual CPUs the workloads need (before oversubscription is applied to the host). */
  vCpus: number
  memoryGB: number
  /** Usable data storage in decimal TB, at the chosen resiliency. */
  usableStorageTB: number
}

export interface ReverseSizingConstraints {
  minNodes: number
  maxNodes: number
  drive: DrivePreference
  /** Absent means the best resiliency each node count allows (three-way mirror from 3 machines, two-way below). */
  resiliency?: ResiliencyType
  vCpuOversubscriptionRatio: number
  /** Keep one machine of compute spare. Ignored (and false) for a single machine. */
  nPlusOne: boolean
}

export type SizingTier = 'minimum' | 'recommended' | 'scaled-up'

export interface SizingOption {
  tier: SizingTier
  /** Extra room added to every requirement for this tier, in percent. */
  headroomPct: number
  hardware: HardwareInputs
  advanced: AdvancedSettings
  resiliency: ResiliencyType
  /** Capacity math, so the headroom can be read off. */
  capacity: { rawPoolTB: number; availableForVolumesTB: number; effectiveUsableTB: number; requiredUsableTB: number; headroomUsableTB: number }
  compute: { vCpusAvailable: number; vCpusRequired: number; memoryGBAvailable: number; memoryGBRequired: number; basis: 'N+1' | 'all machines' }
}

export interface ReverseSizingResult {
  options: SizingOption[]
  error: string | null
  /** Why a tier is missing, in plain words, e.g. nothing fits inside the maximum node count. */
  notes: string[]
}

export const TIER_HEADROOM: Record<SizingTier, number> = { minimum: 0, recommended: 20, 'scaled-up': 50 }

const DRIVE_SIZES_TB: Record<DrivePreference, number[]> = {
  nvme: [0.96, 1.92, 3.84, 7.68, 15.36],
  ssd: [0.96, 1.92, 3.84, 7.68],
  hdd: [4, 8, 12, 16, 20],
}
const CORES_PER_NODE = [16, 24, 32, 48, 64, 96, 128]
const MEMORY_PER_NODE_GB = [128, 256, 384, 512, 768, 1024, 1536, 2048]
const MAX_CAPACITY_DRIVES = 16

function baseHardware(drive: DrivePreference): Pick<HardwareInputs, 'capacityMediaType' | 'cacheMediaType' | 'cacheDrivesPerNode' | 'cacheDriveSizeTB'> {
  // HDD capacity needs a flash cache tier; flash capacity runs flat.
  return drive === 'hdd'
    ? { capacityMediaType: 'hdd', cacheMediaType: 'nvme', cacheDrivesPerNode: 2, cacheDriveSizeTB: 1.6 }
    : { capacityMediaType: drive, cacheMediaType: 'none', cacheDrivesPerNode: 0, cacheDriveSizeTB: 0 }
}

function validate(req: ReverseSizingRequirements, c: ReverseSizingConstraints): string | null {
  const nums = [req.vCpus, req.memoryGB, req.usableStorageTB, c.minNodes, c.maxNodes, c.vCpuOversubscriptionRatio]
  if (!nums.every(Number.isFinite)) return 'Enter numbers for every requirement and constraint.'
  if (req.vCpus < 0 || req.memoryGB < 0 || req.usableStorageTB < 0) return 'Requirements cannot be negative.'
  if (req.vCpus === 0 && req.memoryGB === 0 && req.usableStorageTB === 0) return 'Enter at least one requirement: vCPUs, memory or usable storage.'
  if (c.minNodes < 1 || c.maxNodes > 16 || Math.ceil(c.minNodes) > Math.floor(c.maxNodes)) return 'Enter a node range within 1 to 16, with the minimum not above the maximum.'
  if (c.vCpuOversubscriptionRatio < 1) return 'The vCPU oversubscription ratio must be 1 or more.'
  return null
}

/** The smallest hardware at this node count that meets the requirements with the given headroom, or null. */
function sizeForNodeCount(
  nodeCount: number,
  req: ReverseSizingRequirements,
  c: ReverseSizingConstraints,
  headroomPct: number,
): SizingOption | null {
  const grow = 1 + headroomPct / 100
  const wanted: ResiliencyType = c.resiliency ?? 'three-way-mirror'
  if (c.resiliency && nodeCount < minNodesForResiliency(c.resiliency)) return null
  const resiliency = c.resiliency ?? clampResiliency(wanted, nodeCount).resiliency
  const advanced: AdvancedSettings = { ...DEFAULT_ADVANCED_SETTINGS, defaultResiliency: resiliency, vCpuOversubscriptionRatio: c.vCpuOversubscriptionRatio, maintenanceReserveMode: c.nPlusOne && nodeCount > 1 ? 'n+1' : 'none' }
  const failover = c.nPlusOne && nodeCount > 1
  const needVCpus = req.vCpus * grow
  const needMem = req.memoryGB * grow
  const needUsable = req.usableStorageTB * grow

  const mkHardware = (extra: Partial<HardwareInputs>): HardwareInputs => ({
    nodeCount, coresPerNode: 16, memoryPerNodeGB: 128, hyperthreadingEnabled: true,
    capacityDrivesPerNode: 2, capacityDriveSizeTB: DRIVE_SIZES_TB[c.drive][0], ...baseHardware(c.drive), ...extra,
  })
  const computeFits = (hw: HardwareInputs) => {
    const r = computeCompute(hw, advanced)
    return (failover ? r.usableVCpusN1 : r.usableVCpus) >= needVCpus && (failover ? r.usableMemoryGBN1 : r.usableMemoryGB) >= needMem
  }

  // Compute: the smallest cores, then the smallest memory, that cover the demand.
  const cores = CORES_PER_NODE.find((n) => computeFits(mkHardware({ coresPerNode: n, memoryPerNodeGB: MEMORY_PER_NODE_GB[MEMORY_PER_NODE_GB.length - 1] })))
  const memory = cores === undefined ? undefined : MEMORY_PER_NODE_GB.find((m) => computeFits(mkHardware({ coresPerNode: cores, memoryPerNodeGB: m })))
  if (cores === undefined || memory === undefined) return null

  // Storage: the fewest drives, then the smallest drive size, that give the usable capacity.
  const minDrives = c.drive === 'hdd' ? 4 : 2
  let best: { hw: HardwareInputs; cap: CapacityResult } | null = null
  for (const size of DRIVE_SIZES_TB[c.drive]) {
    for (let drives = minDrives; drives <= MAX_CAPACITY_DRIVES; drives++) {
      const hw = mkHardware({ coresPerNode: cores, memoryPerNodeGB: memory, capacityDrivesPerNode: drives, capacityDriveSizeTB: size })
      const cap = computeCapacity(hw, advanced)
      if (cap.resiliencyClamped || cap.effectiveUsableTB < needUsable) continue
      if (platformRuleIssues(hw).some((i) => i.severity === 'error')) continue
      const rawPerNode = drives * size
      const bestRaw = best ? best.hw.capacityDrivesPerNode * best.hw.capacityDriveSizeTB : Infinity
      // Fewest raw TB first, then fewer and larger drives.
      if (rawPerNode < bestRaw || (rawPerNode === bestRaw && drives < best!.hw.capacityDrivesPerNode)) best = { hw, cap }
      break // more drives of the same size only add capacity; the next size may still use fewer raw TB
    }
  }
  if (!best) return null
  const r = computeCompute(best.hw, advanced)
  const round = (n: number) => Math.round(n * 100) / 100
  return {
    tier: 'minimum', headroomPct, hardware: best.hw, advanced, resiliency: best.cap.resiliencyType,
    capacity: {
      rawPoolTB: round(best.cap.rawPoolTB), availableForVolumesTB: round(best.cap.availableForVolumesTB), effectiveUsableTB: round(best.cap.effectiveUsableTB),
      requiredUsableTB: round(req.usableStorageTB), headroomUsableTB: round(best.cap.effectiveUsableTB - req.usableStorageTB),
    },
    compute: {
      vCpusAvailable: Math.floor(failover ? r.usableVCpusN1 : r.usableVCpus), vCpusRequired: Math.ceil(req.vCpus),
      memoryGBAvailable: Math.floor(failover ? r.usableMemoryGBN1 : r.usableMemoryGB), memoryGBRequired: Math.ceil(req.memoryGB),
      basis: failover ? 'N+1' : 'all machines',
    },
  }
}

const rawTB = (o: SizingOption) => o.hardware.nodeCount * o.hardware.capacityDrivesPerNode * o.hardware.capacityDriveSizeTB

/** The best option for one tier: fewest machines, then least raw storage, then fewest cores, then least memory. */
function bestForTier(tier: SizingTier, req: ReverseSizingRequirements, c: ReverseSizingConstraints): SizingOption | null {
  const min = Math.ceil(c.minNodes)
  const max = Math.floor(c.maxNodes)
  const found: SizingOption[] = []
  for (let n = min; n <= max; n++) {
    const o = sizeForNodeCount(n, req, c, TIER_HEADROOM[tier])
    if (o) found.push({ ...o, tier })
  }
  found.sort((a, b) => a.hardware.nodeCount - b.hardware.nodeCount || rawTB(a) - rawTB(b) || a.hardware.coresPerNode - b.hardware.coresPerNode || a.hardware.memoryPerNodeGB - b.hardware.memoryPerNodeGB)
  return found[0] ?? null
}

export function sizeHardware(req: ReverseSizingRequirements, c: ReverseSizingConstraints): ReverseSizingResult {
  const error = validate(req, c)
  if (error) return { options: [], error, notes: [] }
  const options: SizingOption[] = []
  const notes: string[] = []
  for (const tier of ['minimum', 'recommended', 'scaled-up'] as SizingTier[]) {
    const o = bestForTier(tier, req, c)
    if (o) options.push(o)
    else notes.push(`No ${tier} configuration (${TIER_HEADROOM[tier]}% headroom) fits within ${Math.floor(c.maxNodes)} machines and the largest drives and memory modelled here. Raise the maximum, relax the resiliency, or split the workloads.`)
  }
  return { options, error: null, notes }
}
