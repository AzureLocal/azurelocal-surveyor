import { describe, expect, it } from 'vitest'
import { resiliencyDisplayName } from '../../components/CapacityReport'
import capacityReport from '../../components/CapacityReport.tsx?raw'
import xlsxSource from '../../exporters/xlsx.ts?raw'
import { computeCapacity } from '../capacity'
import { DEFAULT_ADVANCED_SETTINGS } from '../types'
import { useSurveyorStore } from '../../state/store'

describe('report resiliency labels follow the selected resiliency (issue 161)', () => {
  it('names every resiliency option', () => {
    expect(resiliencyDisplayName('two-way-mirror')).toBe('Two-Way Mirror')
    expect(resiliencyDisplayName('three-way-mirror')).toBe('Three-Way Mirror')
    expect(resiliencyDisplayName('dual-parity')).toBe('Dual Parity')
    expect(resiliencyDisplayName('nested-two-way')).toBe('Nested Two-Way')
    expect(resiliencyDisplayName('four-way-mirror')).toBe('Four-Way Mirror')
  })

  it('the efficiency shown is the capacity result factor, not a hard-coded 33.3 percent', () => {
    const two = computeCapacity({ ...useSurveyorStore.getState().hardware, nodeCount: 2 }, { ...DEFAULT_ADVANCED_SETTINGS, defaultResiliency: 'two-way-mirror' })
    expect(two.resiliencyType).toBe('two-way-mirror')
    expect((two.resiliencyFactor * 100).toFixed(1)).toBe('50.0')
    expect(capacityReport).toContain('selectedEfficiencyPct')
    expect(capacityReport).toContain('Comparison, not selected')
  })

  it('the Excel reference heading takes the label from the quick start result', () => {
    expect(xlsxSource).not.toContain('Best Practice Reference (Three-Way Mirror)')
    expect(xlsxSource).toContain('row.resiliencyLabel')
  })
})
