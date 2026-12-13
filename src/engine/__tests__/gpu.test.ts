/**
 * GPU modelling (#157): inputs, fit check, reports and the sizing handoff.
 * Support limits follow Learn "Prepare GPUs for Azure Local" (supported GPU models table).
 */
import Ajv2020 from 'ajv/dist/2020'
import { afterEach, describe, expect, it, vi } from 'vitest'
import schemaText from '../../../docs/reference/sizing-handoff.schema.json?raw'
import { createSizingHandoff } from '../../exporters/sizing-handoff'
import { generateMarkdown } from '../../exporters/markdown'
import { createPlanManifest } from '../../exporters/json'
import { createProject, parseProject } from '../../state/project'
import { createSurveyorStore, normalizePersistedState, useSurveyorStore } from '../../state/store'
import { assessHardwareFit } from '../fit'
import { DEFAULT_GPU, GPU_CATALOG, assessGpu, describeGpu, getGpuModel, normalizeGpu, type GpuInputs } from '../gpu'

const validate = new Ajv2020({ allErrors: true, strict: false, validateFormats: false }).compile(JSON.parse(schemaText))
const gpu = (patch: Partial<GpuInputs> = {}): GpuInputs => ({ ...DEFAULT_GPU, enabled: true, ...patch })
const NOW = new Date('2026-12-01T00:00:00.000Z')

describe('GPU catalog (Learn supported GPU models)', () => {
  it('matches the support table', () => {
    const by = (id: string) => getGpuModel(id)!
    expect(by('nvidia-t4')).toMatchObject({ gpuP: false, ddaArcVm: true, ddaAks: true })
    expect(by('nvidia-a10')).toMatchObject({ gpuP: true, ddaArcVm: false, ddaUnmanaged: true, ddaAks: false })
    expect(by('nvidia-a40')).toMatchObject({ gpuP: true, ddaArcVm: false, ddaUnmanaged: true })
    for (const id of ['nvidia-a2', 'nvidia-a16', 'nvidia-l4', 'nvidia-l40', 'nvidia-l40s', 'nvidia-rtx-pro-6000']) expect(by(id)).toMatchObject({ gpuP: true, ddaArcVm: true })
    expect(GPU_CATALOG).toHaveLength(9)
  })
})

describe('assessGpu', () => {
  it('is a no-op when GPU modelling is off', () => {
    expect(assessGpu({ ...DEFAULT_GPU, enabled: false, vmCount: 50 }, 2).fits).toBe(true)
    expect(assessGpu(undefined, 2).errors).toEqual([])
  })
  it('DDA gives one whole GPU to each VM and flags too many VMs', () => {
    expect(assessGpu(gpu({ countPerNode: 2, vmCount: 4 }), 2)).toMatchObject({ slotsAvailable: 4, deficitVms: 0, fits: true })
    const over = assessGpu(gpu({ countPerNode: 2, vmCount: 5 }), 2)
    expect(over.deficitVms).toBe(1)
    expect(over.fits).toBe(false)
    expect(over.errors.join(' ')).toMatch(/5 GPU VMs need a GPU but 4 fit/)
  })
  it('flags a VM whose VRAM exceeds the GPU (DDA)', () => {
    const r = assessGpu(gpu({ modelId: 'nvidia-a2', vramPerVmGB: 24, vmCount: 1 }), 2)
    expect(r.fits).toBe(false)
    expect(r.errors.join(' ')).toMatch(/needs 24 GiB of VRAM but one NVIDIA A2 has 16 GiB/)
  })
  it('GPU-P splits the VRAM and the slots by the partition count', () => {
    const ok = assessGpu(gpu({ modelId: 'nvidia-l40s', mode: 'gpu-p', partitionsPerGpu: 4, countPerNode: 1, vmCount: 8, vramPerVmGB: 12 }), 2)
    expect(ok).toMatchObject({ slotsAvailable: 8, vramPerSlotGB: 12, fits: true })
    const tooBig = assessGpu(gpu({ modelId: 'nvidia-l40s', mode: 'gpu-p', partitionsPerGpu: 4, vramPerVmGB: 13 }), 2)
    expect(tooBig.fits).toBe(false)
    expect(tooBig.errors.join(' ')).toMatch(/partition/)
  })
  it('rejects a mode the model does not support', () => {
    expect(assessGpu(gpu({ modelId: 'nvidia-t4', mode: 'gpu-p' }), 2).errors.join(' ')).toMatch(/does not support GPU partitioning/)
    expect(assessGpu(gpu({ modelId: 'nvidia-a10', mode: 'dda' }), 2).warnings.join(' ')).toMatch(/unmanaged VMs/)
  })
  it('takes the maintenance reserve out of the usable GPUs', () => {
    expect(assessGpu(gpu({ countPerNode: 1, vmCount: 2 }), 2, 0).fits).toBe(true)
    expect(assessGpu(gpu({ countPerNode: 1, vmCount: 2 }), 2, 1)).toMatchObject({ usableGpus: 1, deficitVms: 1, fits: false })
  })
  it('does not check a custom GPU against the support table but still checks VRAM', () => {
    const r = assessGpu(gpu({ modelId: 'custom', customVramGB: 80, vramPerVmGB: 96 }), 2)
    expect(r.fits).toBe(false)
    expect(r.warnings.join(' ')).toMatch(/not checked/)
  })
})

describe('GPU entry in the store', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('is off by default, normalizes bad values and round-trips a project', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
    const store = createSurveyorStore('gpu-test')
    expect(store.getState().gpu.enabled).toBe(false)
    store.getState().setGpu({ enabled: true, modelId: 'nvidia-l4', countPerNode: 2, mode: 'gpu-p', vmCount: 6, vramPerVmGB: 6, partitionsPerGpu: 4 })
    expect(store.getState().gpu).toMatchObject({ enabled: true, modelId: 'nvidia-l4', countPerNode: 2, mode: 'gpu-p' })
    expect(normalizeGpu({ modelId: 'bogus', mode: 'weird', vmCount: 'x' })).toEqual({ ...DEFAULT_GPU, enabled: false })
    const parsed = parseProject(JSON.stringify(createProject(store.getState(), 'gpu')))
    expect(parsed.inputs.gpu).toEqual(store.getState().gpu)
  })
  it('opens an older plan with no gpu key as GPU off', () => {
    expect(normalizePersistedState({}).gpu).toEqual(DEFAULT_GPU)
  })
})

describe('fit check', () => {
  const base = () => ({ ...useSurveyorStore.getState() })
  it('flags a plan that exceeds the GPU count and reports the deficit', () => {
    const state = { ...base(), gpu: gpu({ countPerNode: 1, vmCount: 10 }) }
    const fit = assessHardwareFit(state)
    expect(fit.hasDemand).toBe(true)
    expect(fit.current.deficits.gpuVms).toBeGreaterThan(0)
    expect(fit.current.fits).toBe(false)
    expect(fit.limiting).toContain('gpuVms')
    expect(fit.current.errors.some(e => /need a GPU/.test(e))).toBe(true)
  })
  it('lets adding nodes satisfy a GPU count shortfall but never a VRAM shortfall', () => {
    const count = assessHardwareFit({ ...base(), hardware: { ...base().hardware, nodeCount: 2 }, gpu: gpu({ countPerNode: 1, vmCount: 6 }) })
    expect(count.requiredNodes).toBe(6)
    const vram = assessHardwareFit({ ...base(), gpu: gpu({ modelId: 'nvidia-a2', vramPerVmGB: 32, vmCount: 1 }) })
    expect(vram.requiredNodes).toBeNull()
  })
  it('fits when the GPUs and VRAM are enough, and ignores GPU inputs when off', () => {
    const fits = assessHardwareFit({ ...base(), gpu: gpu({ countPerNode: 2, vmCount: 2 }) })
    expect(fits.current.deficits.gpuVms).toBe(0)
    expect(fits.current.gpu.fits).toBe(true)
    const off = assessHardwareFit({ ...base(), gpu: { ...gpu({ vmCount: 99 }), enabled: false } })
    expect(off.current.deficits.gpuVms).toBe(0)
  })
})

describe('reports and the sizing handoff', () => {
  const withGpu = (patch: Partial<GpuInputs> = {}) => ({ ...useSurveyorStore.getState(), gpu: gpu({ countPerNode: 2, vmCount: 3, vramPerVmGB: 8, ...patch }) })
  it('describes the GPU in the markdown report', () => {
    const md = generateMarkdown(withGpu())
    expect(md).toContain('## GPU')
    expect(md).toContain(describeGpu(withGpu().gpu))
    expect(generateMarkdown(useSurveyorStore.getState())).not.toContain('## GPU')
  })
  it('carries the GPU inputs in the plan manifest', () => {
    expect(createPlanManifest(withGpu()).inputs.gpu).toMatchObject({ enabled: true, countPerNode: 2 })
  })
  it('writes a gpu block at schemaVersion 1.3 and omits it when GPU is off', () => {
    const h = createSizingHandoff(withGpu({ modelId: 'nvidia-l40s', mode: 'gpu-p', partitionsPerGpu: 4, vramPerVmGB: 12 }), NOW)
    expect(h.schemaVersion).toBe('1.3')
    expect(h.gpu).toEqual({ model: 'NVIDIA L40S', count_per_node: 2, assignment_mode: 'gpu_p', vm_count: 3, vram_per_vm_gib: 12, vram_per_gpu_gib: 48, partitions_per_gpu: 4, fits: true })
    expect(validate(h), JSON.stringify(validate.errors)).toBe(true)
    const dda = createSizingHandoff(withGpu({ vmCount: 99 }), NOW)
    expect(dda.gpu).toMatchObject({ assignment_mode: 'dda', fits: false })
    expect(dda.gpu).not.toHaveProperty('partitions_per_gpu')
    expect(validate(dda)).toBe(true)
    const off = createSizingHandoff(useSurveyorStore.getState(), NOW)
    expect(off).not.toHaveProperty('gpu')
    expect(validate(off)).toBe(true)
  })
  it('a 1.1 file without the gpu block still validates', () => {
    const old = JSON.parse(JSON.stringify(createSizingHandoff(useSurveyorStore.getState(), NOW)))
    old.schemaVersion = '1.1'
    expect(validate(old)).toBe(true)
  })
})
