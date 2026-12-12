/**
 * Azure service workload preset catalog.
 *
 * Each entry defines representative resource defaults for a common Arc-enabled
 * or AKS-based service on Azure Local. Defaults are representative mid-range
 * configurations — confirm with Microsoft sizing guidance before quoting.
 *
 * Service presets are independent of the AKS planner. They represent
 * the full resource footprint of the service (compute + storage) as a
 * standalone workload card in the Workload Planner.
 *
 * Last-verified dates indicate when defaults were checked against
 * Microsoft documentation.
 */
import type { ResiliencyType } from './types'

export interface ServicePresetCatalogEntry {
  id: string
  name: string
  shortName: string
  description: string
  category: 'data-services' | 'iot' | 'ai' | 'containers'
  lastVerified: string
  learnUrl: string
  requiresAks: boolean
  defaultVCpusPerInstance: number
  defaultMemoryGBPerInstance: number
  defaultStorageTBPerInstance: number
  defaultPvcResiliency: ResiliencyType
  notes: string
}

export const SERVICE_PRESET_CATALOG: ServicePresetCatalogEntry[] = [
  // ── Data Services ─────────────────────────────────────────────────────────
  {
    id: 'arc-sql-mi-gp',
    name: 'Arc SQL Managed Instance — General Purpose',
    shortName: 'Arc SQL MI (GP)',
    description: 'Azure Arc-enabled SQL Managed Instance, General Purpose tier. Runs on AKS on Azure Local. Includes data controller, SQL MI pods, and persistent volume storage.',
    category: 'data-services',
    lastVerified: 'April 2026',
    learnUrl: 'https://learn.microsoft.com/azure/azure-arc/data/create-sql-managed-instance',
    requiresAks: true,
    defaultVCpusPerInstance: 16,
    defaultMemoryGBPerInstance: 64,
    defaultStorageTBPerInstance: 0.5,
    defaultPvcResiliency: 'three-way-mirror',
    notes: 'Includes data controller overhead. Scale vCPUs and storage to match your database workload. GP tier does not provide HA replicas.',
  },
  {
    id: 'arc-sql-mi-bc',
    name: 'Arc SQL Managed Instance — Business Critical',
    shortName: 'Arc SQL MI (BC)',
    description: 'Azure Arc-enabled SQL Managed Instance, Business Critical tier. Includes multiple SQL replicas for HA and faster failover. Higher compute and storage than GP.',
    category: 'data-services',
    lastVerified: 'April 2026',
    learnUrl: 'https://learn.microsoft.com/azure/azure-arc/data/create-sql-managed-instance',
    requiresAks: true,
    defaultVCpusPerInstance: 32,
    defaultMemoryGBPerInstance: 128,
    defaultStorageTBPerInstance: 1,
    defaultPvcResiliency: 'three-way-mirror',
    notes: 'Business Critical tier includes 2 additional readable secondary replicas. Storage shown is per primary replica — total footprint is higher with replicas.',
  },
  {
    id: 'arc-iot-operations',
    name: 'Azure IoT Operations',
    shortName: 'IoT Operations',
    description: 'Azure IoT Operations on AKS on Azure Local. Includes MQTT broker, data processor pipeline, OPC UA broker, and Azure Arc connectivity components.',
    category: 'iot',
    lastVerified: 'April 2026',
    learnUrl: 'https://learn.microsoft.com/azure/iot-operations/overview-iot-operations',
    requiresAks: true,
    defaultVCpusPerInstance: 12,
    defaultMemoryGBPerInstance: 32,
    defaultStorageTBPerInstance: 0.1,
    defaultPvcResiliency: 'three-way-mirror',
    notes: 'Resources vary with message throughput and pipeline complexity. Add headroom for observability agents (Azure Monitor, OTEL collector).',
  },
  {
    // The id stays arc-ai-foundry-local so saved plans keep their preset. The name says what it is: the Arc extension on AKS.
    id: 'arc-ai-foundry-local',
    name: 'Foundry Local on Azure Local (Arc extension on AKS, no GPU)',
    shortName: 'Foundry Local on AKS',
    description: 'Foundry Local on Azure Local: the Azure Arc extension that serves models from an AKS Arc cluster on Azure Local (inference operator, gateway, model deployments). Assumes 32 vCPU and 128 GB of memory across the cluster for CPU-based inference and 0.5 TB of model cache storage, with NO GPU. This is not Foundry Local running in a VM: for that, use the Foundry Local VM preset. Sources: https://learn.microsoft.com/azure/azure-sovereign-clouds/private/foundry-local/what-is-foundry-local-on-azure-local and https://learn.microsoft.com/azure/azure-sovereign-clouds/private/foundry-local/concept-requirements',
    category: 'ai',
    lastVerified: 'December 2026',
    learnUrl: 'https://learn.microsoft.com/azure/azure-sovereign-clouds/private/foundry-local/concept-requirements',
    requiresAks: true,
    defaultVCpusPerInstance: 32,
    defaultMemoryGBPerInstance: 128,
    defaultStorageTBPerInstance: 0.5,
    defaultPvcResiliency: 'three-way-mirror',
    notes: 'Learn lists a 4 vCPU / 16 GiB worker as the minimum and 8 vCPU / 32 GiB as recommended, with the model cache PVC at 100 GiB by default; this preset is a larger CPU serving baseline, not a Microsoft minimum. GPU-backed deployments and vLLM need NVIDIA GPU nodes (DDA) in the AKS Arc cluster and are not sized here. Model weights beyond the cache are not included.',
  },
  {
    id: 'foundry-local-vm',
    name: 'Foundry Local VM (Windows or Linux VM, optional GPU)',
    shortName: 'Foundry Local VM',
    description: 'Foundry Local running inside one Windows or Linux virtual machine on Azure Local, not the AKS Arc service. Assumes 8 vCPU, 32 GB of memory and 0.15 TB of disk (about 50 GB for the OS and 100 GB for the model cache) per VM. GPU assumption: none by default, because Foundry Local falls back to CPU models; for GPU-accelerated models plan 1 NVIDIA GPU with at least 24 GB of VRAM per VM (48 GB recommended for production), attached with DDA or GPU-P. The preset does not add the GPU to the totals. Sources: https://learn.microsoft.com/azure/foundry-local/what-is-foundry-local, https://learn.microsoft.com/azure/foundry-local/concepts/foundry-local-architecture and https://learn.microsoft.com/azure/azure-arc/agents-tools-foundry-local/requirements',
    category: 'ai',
    lastVerified: 'December 2026',
    learnUrl: 'https://learn.microsoft.com/azure/foundry-local/what-is-foundry-local',
    requiresAks: false,
    defaultVCpusPerInstance: 8,
    defaultMemoryGBPerInstance: 32,
    defaultStorageTBPerInstance: 0.15,
    defaultPvcResiliency: 'three-way-mirror',
    notes: 'Basis: Learn gives 8 vCPU / 32 GB / 50 GB or more with one NVIDIA GPU of 24 GB VRAM or more as the minimum model host for GPT-OSS-20B (16 vCPU / 64 GB / 48 GB VRAM recommended for production). Windows needs Windows 11 24H2 (build 26100) or later, and a GPU, NPU or Copilot+ PC is not required when the model has a CPU variant. Foundry Local is built for a single user on a device, not as a multi-user server; for concurrent users use the AKS Arc preset or a server runtime. The VM is a normal Azure Local VM: it is not placed on AKS. The GPU is not part of the preset totals; plan it with the hardware.',
  },
  {
    id: 'arc-container-apps',
    name: 'Azure Container Apps (Connected)',
    shortName: 'Container Apps',
    description: 'Azure Container Apps Connected Environment on AKS on Azure Local. Includes Envoy ingress controller, KEDA event-driven scaling, and Dapr runtime.',
    category: 'containers',
    lastVerified: 'April 2026',
    learnUrl: 'https://learn.microsoft.com/azure/container-apps/azure-local-overview',
    requiresAks: true,
    defaultVCpusPerInstance: 8,
    defaultMemoryGBPerInstance: 32,
    defaultStorageTBPerInstance: 0.05,
    defaultPvcResiliency: 'two-way-mirror',
    notes: 'Baseline infrastructure sizing. Scale worker nodes based on your container workload density and expected replica counts.',
  },
]

export interface ServicePresetInstance {
  id: string          // unique instance id (uuid-like)
  catalogId: string   // references SERVICE_PRESET_CATALOG entry
  enabled: boolean
  instanceCount: number
  // Optional per-instance overrides — undefined = use catalog default
  vCpusOverride?: number
  memoryGBOverride?: number
  storageTBOverride?: number
}

export interface ServicePresetTotals {
  totalVCpus: number
  totalMemoryGB: number
  totalStorageTB: number
}

export function getCatalogEntry(catalogId: string): ServicePresetCatalogEntry | undefined {
  return SERVICE_PRESET_CATALOG.find((e) => e.id === catalogId)
}

export function computeServicePreset(
  instance: ServicePresetInstance,
): ServicePresetTotals {
  const entry = getCatalogEntry(instance.catalogId)
  if (!entry || !instance.enabled || instance.instanceCount <= 0) {
    return { totalVCpus: 0, totalMemoryGB: 0, totalStorageTB: 0 }
  }
  const n = instance.instanceCount
  const vCpus   = (instance.vCpusOverride   ?? entry.defaultVCpusPerInstance)    * n
  const memGB   = (instance.memoryGBOverride ?? entry.defaultMemoryGBPerInstance) * n
  const storTB  = round2((instance.storageTBOverride ?? entry.defaultStorageTBPerInstance) * n)
  return { totalVCpus: vCpus, totalMemoryGB: memGB, totalStorageTB: storTB }
}

export function computeAllServicePresets(instances: ServicePresetInstance[], aksEnabled = false): ServicePresetTotals {
  return instances.reduce(
    (acc, inst) => {
      const t = computeServicePreset(inst)
      const hosted = aksEnabled && getCatalogEntry(inst.catalogId)?.requiresAks
      return {
        totalVCpus:    acc.totalVCpus    + (hosted ? 0 : t.totalVCpus),
        totalMemoryGB: acc.totalMemoryGB + (hosted ? 0 : t.totalMemoryGB),
        totalStorageTB: round2(acc.totalStorageTB + t.totalStorageTB),
      }
    },
    { totalVCpus: 0, totalMemoryGB: 0, totalStorageTB: 0 },
  )
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
