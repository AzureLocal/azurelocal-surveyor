import { describe, it, expect } from 'vitest'
import { clampResiliency } from '../capacity'

describe('default resiliency follows the node count', () => {
  it('a two-node plan falls back from three-way mirror to two-way mirror', () => {
    expect(clampResiliency('three-way-mirror', 2)).toEqual({ resiliency: 'two-way-mirror', clamped: true })
  })
  it('a two-node plan falls back from dual parity to two-way mirror', () => {
    expect(clampResiliency('dual-parity', 2)).toEqual({ resiliency: 'two-way-mirror', clamped: true })
  })
  it('a valid choice is kept', () => {
    expect(clampResiliency('two-way-mirror', 2).clamped).toBe(false)
    expect(clampResiliency('three-way-mirror', 4).clamped).toBe(false)
  })
})
