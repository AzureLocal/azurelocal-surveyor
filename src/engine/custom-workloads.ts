import type { CustomWorkload } from './types'

// ─── JSON import ──────────────────────────────────────────────────────────────

export interface ParseCustomWorkloadsResult {
  workloads: CustomWorkload[]
  imported: number
  error: string | null
  /** Values that were replaced by a default, names that were shortened and fields that were ignored. Empty for a clean file. */
  warnings: string[]
}

/** Longest workload name kept on import; a longer one is shortened and reported. */
export const MAX_WORKLOAD_NAME_LENGTH = 100
/** internalMirrorFactor outside 1 to 4 is not a mirror this planner models. */
export const MAX_INTERNAL_MIRROR_FACTOR = 4

const KNOWN_FIELDS = new Set(['name', 'description', 'enabled', 'vmCount', 'vCpusPerVm', 'memoryPerVmGB', 'osDiskPerVmGB', 'storageTB', 'internalMirrorFactor', 'bandwidthMbps', 'id', 'resiliency'])

/**
 * Parse, validate, and normalise a JSON string into CustomWorkload objects.
 *
 * Accepts either a single workload object or an array. The `resiliency` field
 * is silently stripped when present (resiliency is now per-volume, not per
 * workload). All optional numeric/boolean fields fall back to safe defaults
 * when absent or out-of-range so the caller never receives a partially-valid
 * object.
 *
 * Returns `{ workloads, imported, error }`. When `error` is non-null, the
 * workloads array will be empty and the caller should display the message.
 */
export function parseCustomWorkloadsJson(text: string): ParseCustomWorkloadsResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { workloads: [], imported: 0, error: 'Invalid JSON — check the format and try again.', warnings: [] }
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { workloads: [], imported: 0, error: 'JSON must be an object or array of workload objects.', warnings: [] }
  }

  // Support both single object and array
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
  const workloads: CustomWorkload[] = []
  const warnings: string[] = []

  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const obj = item as Record<string, unknown>

    // Required: name must be a non-empty string
    if (typeof obj.name !== 'string' || !obj.name.trim()) {
      return { workloads: [], imported: 0, error: 'One or more workloads is missing a "name" field.', warnings: [] }
    }

    const label = obj.name.trim().slice(0, 40)
    const rangeRules: [string, number, (n: number) => boolean, string][] = [
      ['vmCount', 1, (n) => n >= 1, 'at least 1'],
      ['vCpusPerVm', 4, (n) => n >= 1, 'at least 1'],
      ['memoryPerVmGB', 16, (n) => n >= 1, 'at least 1'],
      ['osDiskPerVmGB', 200, (n) => n >= 0, '0 or more'],
      ['storageTB', 0, (n) => n >= 0, '0 or more'],
      ['internalMirrorFactor', 1, (n) => n >= 1 && n <= MAX_INTERNAL_MIRROR_FACTOR, `from 1 to ${MAX_INTERNAL_MIRROR_FACTOR}`],
      ['bandwidthMbps', 0, (n) => n >= 0, '0 or more'],
    ]
    for (const [field, fallback, ok, need] of rangeRules) {
      const v = obj[field]
      if (v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && ok(v))) {
        warnings.push(`"${label}": ${field} must be a number ${need}; using ${fallback}.`)
      }
    }
    const unknown = Object.keys(obj).filter((k) => !KNOWN_FIELDS.has(k))
    if (unknown.length > 0) warnings.push(`"${label}": ignored unknown field${unknown.length !== 1 ? 's' : ''} ${unknown.join(', ')}.`)
    const trimmedName = obj.name.trim()
    if (trimmedName.length > MAX_WORKLOAD_NAME_LENGTH) warnings.push(`"${label}": name shortened to ${MAX_WORKLOAD_NAME_LENGTH} characters.`)

    const wl: CustomWorkload = {
      id: `cw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name:                 trimmedName.slice(0, MAX_WORKLOAD_NAME_LENGTH),
      description:          typeof obj.description === 'string'                                    ? obj.description          : '',
      enabled:              typeof obj.enabled === 'boolean'                                       ? obj.enabled              : true,
      vmCount:              typeof obj.vmCount === 'number'              && obj.vmCount >= 1       ? obj.vmCount              : 1,
      vCpusPerVm:           typeof obj.vCpusPerVm === 'number'          && obj.vCpusPerVm >= 1    ? obj.vCpusPerVm           : 4,
      memoryPerVmGB:        typeof obj.memoryPerVmGB === 'number'        && obj.memoryPerVmGB >= 1 ? obj.memoryPerVmGB        : 16,
      osDiskPerVmGB:        typeof obj.osDiskPerVmGB === 'number'        && obj.osDiskPerVmGB >= 0 ? obj.osDiskPerVmGB        : 200,
      storageTB:            typeof obj.storageTB === 'number'            && obj.storageTB >= 0     ? obj.storageTB            : 0,
      internalMirrorFactor: typeof obj.internalMirrorFactor === 'number' && obj.internalMirrorFactor >= 1 && obj.internalMirrorFactor <= MAX_INTERNAL_MIRROR_FACTOR ? obj.internalMirrorFactor : 1,
      bandwidthMbps:        typeof obj.bandwidthMbps === 'number'        && obj.bandwidthMbps >= 0 ? obj.bandwidthMbps        : 0,
      // resiliency silently stripped if present in imported JSON
    }
    workloads.push(wl)
  }

  if (workloads.length === 0) {
    return { workloads: [], imported: 0, error: 'No valid workload objects found in JSON.', warnings: [] }
  }

  return { workloads, imported: workloads.length, error: null, warnings }
}

// ─── Compute ──────────────────────────────────────────────────────────────────

function computeTotals(workload: CustomWorkload) {
  const totalVCpus = workload.vmCount * workload.vCpusPerVm
  const totalMemGB = workload.vmCount * workload.memoryPerVmGB
  const osDiskTB = (workload.vmCount * workload.osDiskPerVmGB) / 1024
  // Apply internal mirror factor: data storage footprint = logical × mirror
  const storageTB = workload.storageTB * (workload.internalMirrorFactor ?? 1)
  const totalStorageTB = osDiskTB + storageTB

  return { totalVCpus, totalMemGB, osDiskTB, storageTB, totalStorageTB }
}

export function computeAllCustomWorkloads(workloads: CustomWorkload[]) {
  let totalVCpus = 0
  let totalMemoryGB = 0
  let totalStorageTB = 0

  for (const workload of workloads) {
    if (!workload.enabled) continue

    const totals = computeTotals(workload)
    totalVCpus += totals.totalVCpus
    totalMemoryGB += totals.totalMemGB
    totalStorageTB += totals.totalStorageTB
  }

  return {
    totalVCpus,
    totalMemoryGB,
    totalStorageTB: Math.round(totalStorageTB * 100) / 100,
  }
}