import { describe, it, expect } from 'vitest'
import { clampResiliency, validResiliencyOptions } from '../capacity'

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

describe('default resiliency for 2, 3 and 4 or more nodes (issue 160)', () => {
  it('2 nodes: three-way mirror is not offered and a three-way default becomes two-way mirror', () => {
    expect(validResiliencyOptions(2)).not.toContain('three-way-mirror')
    expect(clampResiliency('three-way-mirror', 2)).toEqual({ resiliency: 'two-way-mirror', clamped: true })
  })
  it('3 nodes: three-way mirror is offered and kept', () => {
    expect(validResiliencyOptions(3)).toContain('three-way-mirror')
    expect(clampResiliency('three-way-mirror', 3)).toEqual({ resiliency: 'three-way-mirror', clamped: false })
  })
  it.each([4, 8, 16])('%i nodes: three-way mirror is offered and kept', (n) => {
    expect(validResiliencyOptions(n)).toContain('three-way-mirror')
    expect(clampResiliency('three-way-mirror', n).clamped).toBe(false)
  })
})
