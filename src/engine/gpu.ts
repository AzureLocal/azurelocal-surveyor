/**
 * GPU workload model: GPU model, GPUs per node, assignment mode, GPU VMs and VRAM per VM.
 *
 * Sources (Microsoft Learn, checked 2026-12):
 * - Prepare GPUs for Azure Local: DDA vs GPU-P and the supported GPU model table
 *   https://learn.microsoft.com/azure/azure-local/manage/gpu-preparation
 * - Manage GPUs using partitioning: GPU-P limits (homogeneous GPUs, one partition per VM, automatic assignment)
 *   https://learn.microsoft.com/azure/azure-local/manage/gpu-manage-via-partitioning
 * - GPUs for AKS on Azure Local: AKS Arc supports DDA only, per-SKU GPU memory
 *   https://learn.microsoft.com/azure/aks-hybrid-edge/local/hyperconverged/deploy-gpu-node-pool
 *
 * Model: a DDA VM takes one whole physical GPU. A GPU-P VM takes one equal partition of a GPU (a VM can hold at most
 * one partition). A GPU is DDA or GPU-P, not both, and the cluster is homogeneous, so one model and one mode apply to
 * the whole plan. The VRAM per VM must fit in one GPU (DDA) or one partition (GPU-P: GPU VRAM / partitions per GPU).
 * Maintenance reserve nodes (N+1, N+2) take their GPUs out of the usable pool, the same way they reduce vCPU and memory.
 */

export type GpuMode = 'dda' | 'gpu-p'

export interface GpuModel {
  id: string
  name: string
  /** VRAM of one GPU device as the host sees it, in GiB. The A16 board holds four 16 GiB GPUs; count each device. */
  vramGB: number
  /** DDA for VMs enabled by Azure Arc. */
  ddaArcVm: boolean
  /** DDA for unmanaged VMs. */
  ddaUnmanaged: boolean
  /** DDA for AKS Arc node pools. */
  ddaAks: boolean
  /** GPU-P for VMs. AKS Arc does not support GPU partitions. */
  gpuP: boolean
}

/** Learn "Prepare GPUs for Azure Local", Supported GPU models table. VRAM from the GPU memory column of the AKS GPU VM size tables and NVIDIA specifications. */
export const GPU_CATALOG: GpuModel[] = [
  { id: 'nvidia-t4', name: 'NVIDIA T4', vramGB: 16, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: false },
  { id: 'nvidia-a2', name: 'NVIDIA A2', vramGB: 16, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
  { id: 'nvidia-a10', name: 'NVIDIA A10', vramGB: 24, ddaArcVm: false, ddaUnmanaged: true, ddaAks: false, gpuP: true },
  { id: 'nvidia-a16', name: 'NVIDIA A16 (per GPU device)', vramGB: 16, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
  { id: 'nvidia-a40', name: 'NVIDIA A40', vramGB: 48, ddaArcVm: false, ddaUnmanaged: true, ddaAks: false, gpuP: true },
  { id: 'nvidia-l4', name: 'NVIDIA L4', vramGB: 24, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
  { id: 'nvidia-l40', name: 'NVIDIA L40', vramGB: 48, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
  { id: 'nvidia-l40s', name: 'NVIDIA L40S', vramGB: 48, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
  { id: 'nvidia-rtx-pro-6000', name: 'NVIDIA RTX Pro 6000', vramGB: 96, ddaArcVm: true, ddaUnmanaged: true, ddaAks: true, gpuP: true },
]

export const CUSTOM_GPU_ID = 'custom'

export interface GpuInputs {
  enabled: boolean
  /** A GPU_CATALOG id, or "custom" to enter the VRAM by hand (not checked against the Learn support table). */
  modelId: string
  /** VRAM of one GPU in GiB when modelId is "custom". */
  customVramGB: number
  /** Physical GPUs installed in every node. */
  countPerNode: number
  mode: GpuMode
  /** VMs that need a GPU (DDA: one whole GPU each; GPU-P: one partition each). */
  vmCount: number
  /** VRAM each GPU VM needs, in GiB. */
  vramPerVmGB: number
  /** GPU-P only: partitions each GPU is split into (the host's ValidPartitionCounts). */
  partitionsPerGpu: number
}

export const DEFAULT_GPU: GpuInputs = {
  enabled: false,
  modelId: 'nvidia-a2',
  customVramGB: 16,
  countPerNode: 1,
  mode: 'dda',
  vmCount: 1,
  vramPerVmGB: 8,
  partitionsPerGpu: 4,
}

export function getGpuModel(modelId: string): GpuModel | undefined {
  return GPU_CATALOG.find(m => m.id === modelId)
}

export function normalizeGpu(value: unknown): GpuInputs {
  const src = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const num = (key: keyof GpuInputs, fallback: number) => typeof src[key] === 'number' && Number.isFinite(src[key]) ? src[key] as number : fallback
  const modelId = typeof src.modelId === 'string' && (src.modelId === CUSTOM_GPU_ID || getGpuModel(src.modelId)) ? src.modelId : DEFAULT_GPU.modelId
  return {
    enabled: src.enabled === true,
    modelId,
    customVramGB: num('customVramGB', DEFAULT_GPU.customVramGB),
    countPerNode: num('countPerNode', DEFAULT_GPU.countPerNode),
    mode: src.mode === 'gpu-p' ? 'gpu-p' : 'dda',
    vmCount: num('vmCount', DEFAULT_GPU.vmCount),
    vramPerVmGB: num('vramPerVmGB', DEFAULT_GPU.vramPerVmGB),
    partitionsPerGpu: num('partitionsPerGpu', DEFAULT_GPU.partitionsPerGpu),
  }
}

export interface GpuAssessment {
  enabled: boolean
  modelName: string
  mode: GpuMode
  /** GPUs usable for workloads after the maintenance reserve. */
  usableGpus: number
  /** VRAM of one DDA GPU or one GPU-P partition, in GiB. */
  vramPerSlotGB: number
  /** VMs the usable GPUs can host (one GPU, or one partition, each). */
  slotsAvailable: number
  slotsRequired: number
  /** VMs that do not get a GPU. */
  deficitVms: number
  errors: string[]
  warnings: string[]
  fits: boolean
}

export function gpuDemandVms(gpu: GpuInputs | undefined): number {
  return gpu?.enabled ? Math.max(0, gpu.vmCount) : 0
}

/** Checks the GPU inputs against `nodeCount` nodes with `reserveNodes` held back for maintenance. */
export function assessGpu(gpu: GpuInputs | undefined, nodeCount: number, reserveNodes = 0): GpuAssessment {
  if (!gpu?.enabled) {
    return { enabled: false, modelName: '', mode: 'dda', usableGpus: 0, vramPerSlotGB: 0, slotsAvailable: 0, slotsRequired: 0, deficitVms: 0, errors: [], warnings: [], fits: true }
  }
  const model = getGpuModel(gpu.modelId)
  const modelName = model?.name ?? 'Custom GPU'
  const gpuVramGB = model ? model.vramGB : gpu.customVramGB
  const errors: string[] = []
  const warnings: string[] = []
  const whole = (v: number, min: number) => Number.isInteger(v) && v >= min
  if (!whole(gpu.countPerNode, 0)) errors.push('GPUs per node must be a whole number.')
  if (!whole(gpu.vmCount, 0)) errors.push('The number of GPU VMs must be a whole number.')
  if (!(gpuVramGB > 0)) errors.push('Enter the VRAM of one GPU.')
  if (!(gpu.vramPerVmGB >= 0) || !Number.isFinite(gpu.vramPerVmGB)) errors.push('VRAM per VM must be zero or more.')
  const partitions = gpu.mode === 'gpu-p' ? gpu.partitionsPerGpu : 1
  if (gpu.mode === 'gpu-p' && !whole(partitions, 1)) errors.push('Partitions per GPU must be a whole number of at least 1.')

  if (model) {
    if (gpu.mode === 'dda' && !model.ddaArcVm && !model.ddaUnmanaged) errors.push(`${model.name} is not supported for discrete device assignment on Azure Local.`)
    if (gpu.mode === 'gpu-p' && !model.gpuP) errors.push(`${model.name} does not support GPU partitioning (GPU-P) on Azure Local. Use DDA or choose another model.`)
    if (gpu.mode === 'dda' && model.ddaUnmanaged && !model.ddaArcVm) warnings.push(`${model.name} supports DDA only for unmanaged VMs, not for VMs enabled by Azure Arc.`)
  } else if (gpu.modelId === CUSTOM_GPU_ID) {
    warnings.push('A custom GPU is not checked against the Azure Local supported GPU list. Confirm support in the Azure Local catalog.')
  }
  if (gpu.mode === 'dda') warnings.push('DDA VMs cannot live migrate: a node failure or maintenance restarts the VM on a node with a free GPU. Keep a free GPU on the other nodes (maintenance reserve).')
  else warnings.push('GPU-P needs the same GPU model on every node and one partition count for the whole cluster. A VM gets one partition at most; partitions are assigned automatically.')

  const slotsPerGpu = Math.max(1, Number.isFinite(partitions) ? Math.floor(partitions) : 1)
  const vramPerSlotGB = gpuVramGB > 0 ? gpuVramGB / slotsPerGpu : 0
  const slotsRequired = gpuDemandVms(gpu)
  if (gpu.vramPerVmGB > vramPerSlotGB + 1e-9 && slotsRequired > 0) {
    errors.push(gpu.mode === 'dda'
      ? `Each VM needs ${gpu.vramPerVmGB} GiB of VRAM but one ${modelName} has ${gpuVramGB} GiB. A VM gets one whole GPU in DDA; choose a GPU with more VRAM.`
      : `Each VM needs ${gpu.vramPerVmGB} GiB of VRAM but a partition of a ${modelName} split ${slotsPerGpu} ways has ${round(vramPerSlotGB)} GiB. Use fewer partitions per GPU or a GPU with more VRAM.`)
  }
  const usableNodes = Math.max(0, nodeCount - reserveNodes)
  const usableGpus = Math.max(0, Math.floor(gpu.countPerNode)) * usableNodes
  const slotsAvailable = usableGpus * slotsPerGpu
  const deficitVms = Math.max(0, slotsRequired - slotsAvailable)
  if (deficitVms > 0) errors.push(`${slotsRequired} GPU VM${slotsRequired === 1 ? '' : 's'} need a GPU but ${slotsAvailable} fit${slotsAvailable === 1 ? 's' : ''} on ${usableGpus} usable GPU${usableGpus === 1 ? '' : 's'} (${gpu.mode === 'dda' ? 'one whole GPU per VM' : `${slotsPerGpu} partitions per GPU`}). Add GPUs per node or nodes.`)
  return { enabled: true, modelName, mode: gpu.mode, usableGpus, vramPerSlotGB, slotsAvailable, slotsRequired, deficitVms, errors, warnings, fits: errors.length === 0 }
}

const round = (n: number) => Math.round(n * 100) / 100

/** One line for reports. Empty when GPU modelling is off. */
export function describeGpu(gpu: GpuInputs | undefined): string {
  if (!gpu?.enabled) return ''
  const model = getGpuModel(gpu.modelId)
  const name = model?.name ?? `Custom GPU (${gpu.customVramGB} GiB)`
  const mode = gpu.mode === 'dda' ? 'DDA (whole GPU per VM)' : `GPU-P (${gpu.partitionsPerGpu} partitions per GPU)`
  return `${gpu.countPerNode} x ${name} per node, ${mode}, ${gpu.vmCount} GPU VM${gpu.vmCount === 1 ? '' : 's'} at ${gpu.vramPerVmGB} GiB VRAM each`
}
