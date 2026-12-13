import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSurveyorStore } from '../state/usePlanStore'
import { sizeHardware, type DrivePreference, type ReverseSizingConstraints, type ReverseSizingRequirements } from '../engine/reverse-sizing'
import type { ResiliencyType } from '../engine/types'

const TIER_TITLE = { minimum: 'Minimum', recommended: 'Recommended (20% headroom)', 'scaled-up': 'Scaled-up (50% headroom, room to grow)' } as const

/** Issue 140: the reverse planner. Hard requirements in, hardware options out, each with its capacity math. Separate from the planner state until you open an option in it. */
export default function SizingCalculatorPage() {
  const store = useSurveyorStore()
  const navigate = useNavigate()
  const [req, setReq] = useState<ReverseSizingRequirements>({ vCpus: 200, memoryGB: 1500, usableStorageTB: 20 })
  const [cons, setCons] = useState<ReverseSizingConstraints>({ minNodes: 2, maxNodes: 16, drive: 'nvme', vCpuOversubscriptionRatio: 4, nPlusOne: true })
  const result = useMemo(() => sizeHardware(req, cons), [req, cons])
  const num = (v: string) => (v === '' ? NaN : Number(v))

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold">Size hardware from requirements</h1>
      <p className="text-sm text-gray-500 mt-2">Enter what has to run and get the cluster to buy: machines, drives per machine, drive size, cores and memory per machine. Every option is checked with the same capacity and compute rules as the planner, and the math is shown. This page does not change your plan until you open an option in the planner.</p>
    </div>
    <div className="panel space-y-4">
      <h2 className="font-semibold">Requirements</h2>
      <div className="grid sm:grid-cols-3 gap-4">
        <label className="text-sm">vCPUs needed<input className="input mt-1" type="number" min={0} value={Number.isNaN(req.vCpus) ? '' : req.vCpus} onChange={(e) => setReq({ ...req, vCpus: num(e.target.value) })} /></label>
        <label className="text-sm">Memory needed (GiB)<input className="input mt-1" type="number" min={0} value={Number.isNaN(req.memoryGB) ? '' : req.memoryGB} onChange={(e) => setReq({ ...req, memoryGB: num(e.target.value) })} /></label>
        <label className="text-sm">Usable storage needed (TB)<input className="input mt-1" type="number" min={0} step="any" value={Number.isNaN(req.usableStorageTB) ? '' : req.usableStorageTB} onChange={(e) => setReq({ ...req, usableStorageTB: num(e.target.value) })} /></label>
      </div>
      <h2 className="font-semibold">Constraints</h2>
      <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <label className="text-sm">Minimum machines<input className="input mt-1" type="number" min={1} max={16} value={Number.isNaN(cons.minNodes) ? '' : cons.minNodes} onChange={(e) => setCons({ ...cons, minNodes: num(e.target.value) })} /></label>
        <label className="text-sm">Maximum machines<input className="input mt-1" type="number" min={1} max={16} value={Number.isNaN(cons.maxNodes) ? '' : cons.maxNodes} onChange={(e) => setCons({ ...cons, maxNodes: num(e.target.value) })} /></label>
        <label className="text-sm">Capacity drives<select className="input mt-1" value={cons.drive} onChange={(e) => setCons({ ...cons, drive: e.target.value as DrivePreference })}><option value="nvme">NVMe</option><option value="ssd">SSD</option><option value="hdd">HDD (with NVMe cache)</option></select></label>
        <label className="text-sm">Resiliency<select className="input mt-1" value={cons.resiliency ?? ''} onChange={(e) => setCons({ ...cons, resiliency: (e.target.value || undefined) as ResiliencyType | undefined })}><option value="">Best for the machine count</option><option value="two-way-mirror">Two-way mirror</option><option value="three-way-mirror">Three-way mirror</option><option value="dual-parity">Dual parity</option><option value="nested-two-way">Nested two-way mirror</option></select></label>
        <label className="text-sm">vCPU : core ratio<input className="input mt-1" type="number" min={1} step="any" value={Number.isNaN(cons.vCpuOversubscriptionRatio) ? '' : cons.vCpuOversubscriptionRatio} onChange={(e) => setCons({ ...cons, vCpuOversubscriptionRatio: num(e.target.value) })} /></label>
        <label className="text-sm flex items-end gap-2 pb-2"><input type="checkbox" checked={cons.nPlusOne} onChange={(e) => setCons({ ...cons, nPlusOne: e.target.checked })} />Keep one machine of compute spare (N+1)</label>
      </div>
    </div>
    {result.error && <p role="alert" className="text-red-600">{result.error}</p>}
    {result.notes.map((n) => <p key={n} role="status" className="text-sm text-amber-700 dark:text-amber-400">{n}</p>)}
    <div className="grid lg:grid-cols-3 gap-4">
      {result.options.map((o) => <section className="panel space-y-3" key={o.tier}>
        <h2 className="font-semibold">{TIER_TITLE[o.tier]}</h2>
        <p><strong>{o.hardware.nodeCount} machine{o.hardware.nodeCount !== 1 ? 's' : ''}</strong> · {o.resiliency.replace(/-/g, ' ')}</p>
        <ul className="text-sm space-y-1">
          <li>Drives per machine: {o.hardware.capacityDrivesPerNode} × {o.hardware.capacityDriveSizeTB} TB {o.hardware.capacityMediaType.toUpperCase()}{o.hardware.cacheDrivesPerNode > 0 ? ` + ${o.hardware.cacheDrivesPerNode} × ${o.hardware.cacheDriveSizeTB} TB ${o.hardware.cacheMediaType.toUpperCase()} cache` : ''}</li>
          <li>CPU per machine: {o.hardware.coresPerNode} physical cores</li>
          <li>Memory per machine: {o.hardware.memoryPerNodeGB} GiB</li>
        </ul>
        <div className="text-xs text-gray-500 space-y-1">
          <p>Storage: raw pool {o.capacity.rawPoolTB} TB, available for volumes {o.capacity.availableForVolumesTB} TB, usable {o.capacity.effectiveUsableTB} TB against {o.capacity.requiredUsableTB} TB required, {o.capacity.headroomUsableTB} TB left over.</p>
          <p>vCPUs ({o.compute.basis}): {o.compute.vCpusAvailable} available, {o.compute.vCpusRequired} required.</p>
          <p>Memory ({o.compute.basis}): {o.compute.memoryGBAvailable} GiB available, {o.compute.memoryGBRequired} GiB required.</p>
        </div>
        <button className="action" onClick={() => { store.setHardware(o.hardware); store.setAdvanced({ defaultResiliency: o.resiliency, vCpuOversubscriptionRatio: o.advanced.vCpuOversubscriptionRatio, maintenanceReserveMode: o.advanced.maintenanceReserveMode }); navigate('/planning/hardware') }}>Open in the planner</button>
      </section>)}
    </div>
    <p className="text-xs text-gray-500">The drive sizes, core counts and memory sizes tried are common planning values, not a certified bill of materials. Confirm the build with your hardware vendor. Network bandwidth and vendor catalogs are out of scope.</p>
  </div>
}
