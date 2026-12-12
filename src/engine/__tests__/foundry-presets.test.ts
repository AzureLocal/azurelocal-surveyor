/**
 * Foundry Local presets (#159): the Arc extension on AKS is named so it cannot be mistaken for Foundry Local in a VM,
 * and a Foundry Local VM preset states its vCPU, memory and GPU assumptions with the source pages.
 */
import { describe, expect, it } from 'vitest'
import { SERVICE_PRESET_CATALOG, computeAllServicePresets, computeServicePreset, getCatalogEntry, type ServicePresetInstance } from '../service-presets'
import { assessHardwareFit } from '../fit'
import { generateWorkloadVolumes } from '../workload-volumes'
import { useSurveyorStore } from '../../state/store'

const inst = (catalogId: string): ServicePresetInstance => ({ id: `i-${catalogId}`, catalogId, enabled: true, instanceCount: 1 })

describe('Arc-on-AKS Foundry Local preset', () => {
  const aks = getCatalogEntry('arc-ai-foundry-local')!
  it('keeps its id and sizing for saved plans', () => {
    expect(aks).toMatchObject({ requiresAks: true, defaultVCpusPerInstance: 32, defaultMemoryGBPerInstance: 128, defaultStorageTBPerInstance: 0.5 })
  })
  it('is named for what it is and states its assumptions and sources', () => {
    expect(aks.name).toMatch(/Arc extension on AKS/)
    expect(aks.name).toMatch(/no GPU/i)
    expect(aks.shortName).toBe('Foundry Local on AKS')
    expect(aks.description).toMatch(/32 vCPU/)
    expect(aks.description).toMatch(/128 GB/)
    expect(aks.description).toMatch(/NO GPU/)
    expect(aks.description).toMatch(/not Foundry Local running in a VM/)
    expect(aks.description).toContain('learn.microsoft.com/azure/azure-sovereign-clouds/private/foundry-local/')
  })
})

describe('Foundry Local VM preset', () => {
  const vm = getCatalogEntry('foundry-local-vm')!
  it('exists as a plain VM workload, not an AKS service', () => {
    expect(vm).toBeDefined()
    expect(vm.requiresAks).toBe(false)
    expect(vm.category).toBe('ai')
    expect(vm.name).toMatch(/Foundry Local VM/)
  })
  it('states vCPU, memory and GPU assumptions with the Learn pages', () => {
    expect(vm).toMatchObject({ defaultVCpusPerInstance: 8, defaultMemoryGBPerInstance: 32, defaultStorageTBPerInstance: 0.15 })
    expect(vm.description).toMatch(/8 vCPU/)
    expect(vm.description).toMatch(/32 GB/)
    expect(vm.description).toMatch(/0\.15 TB/)
    expect(vm.description).toMatch(/GPU/)
    expect(vm.description).toMatch(/24 GB of VRAM/)
    expect(vm.description).toMatch(/DDA or GPU-P/)
    for (const url of ['learn.microsoft.com/azure/foundry-local/what-is-foundry-local', 'azure-arc/agents-tools-foundry-local/requirements']) expect(vm.description).toContain(url)
    expect(vm.learnUrl).toMatch(/^https:\/\/learn\.microsoft\.com\//)
  })
  it('keeps every catalog id unique, with a description and a Learn link', () => {
    expect(new Set(SERVICE_PRESET_CATALOG.map(e => e.id)).size).toBe(SERVICE_PRESET_CATALOG.length)
    for (const e of SERVICE_PRESET_CATALOG) {
      expect(e.description.length).toBeGreaterThan(20)
      expect(e.learnUrl).toMatch(/^https:\/\/learn\.microsoft\.com\//)
    }
    expect(SERVICE_PRESET_CATALOG.filter(e => /foundry/i.test(e.name))).toHaveLength(2)
  })
  it('counts its compute even when AKS is enabled, unlike the AKS-hosted service', () => {
    expect(computeServicePreset(inst('foundry-local-vm'))).toEqual({ totalVCpus: 8, totalMemoryGB: 32, totalStorageTB: 0.15 })
    expect(computeAllServicePresets([inst('foundry-local-vm')], true).totalVCpus).toBe(8)
    expect(computeAllServicePresets([inst('arc-ai-foundry-local')], true).totalVCpus).toBe(0)
  })
  it('gets its own volume and adds no AKS warning to the fit check', () => {
    const state = { ...useSurveyorStore.getState(), servicePresets: [inst('foundry-local-vm')] }
    const fit = assessHardwareFit({ ...state, aks: { ...state.aks, enabled: true } })
    expect(fit.warnings.some(w => /AKS-hosted service compute/.test(w))).toBe(false)
    expect(fit.demand.totalVCpus).toBeGreaterThanOrEqual(8)
    const volumes = generateWorkloadVolumes({
      advanced: state.advanced, avdEnabled: false, aksEnabled: true, aksInputs: state.aks, virtualMachines: state.virtualMachines,
      sofsEnabled: false, mabsEnabled: false, servicePresets: state.servicePresets, customWorkloads: [],
    } as never)
    expect(volumes.some(v => v.name === 'Svc-FoundryLocalVM' && v.plannedSizeTB === 0.15)).toBe(true)
    const withAksPreset = assessHardwareFit({ ...state, servicePresets: [inst('arc-ai-foundry-local')], aks: { ...state.aks, enabled: true } })
    expect(withAksPreset.warnings.some(w => /AKS-hosted service compute/.test(w))).toBe(true)
  })
})
