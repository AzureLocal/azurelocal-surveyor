/**
 * GPU workload inputs: model, GPUs per node, assignment mode (DDA or GPU-P), GPU VMs and VRAM per VM.
 * Limits follow Microsoft Learn: https://learn.microsoft.com/azure/azure-local/manage/gpu-preparation
 */
import { useSurveyorStore } from '../state/usePlanStore'
import { CUSTOM_GPU_ID, GPU_CATALOG, assessGpu, getGpuModel } from '../engine/gpu'

function num(e: React.ChangeEvent<HTMLInputElement>, current: number): number {
  const v = e.target.value
  if (v === '' || v === '-') return current
  const n = +v
  return Number.isNaN(n) ? current : n
}

export default function GpuPlanner() {
  const { gpu, setGpu, hardware, advanced } = useSurveyorStore()
  const reserve = advanced.maintenanceReserveMode === 'n+2' ? 2 : advanced.maintenanceReserveMode === 'n+1' ? 1 : 0
  const result = assessGpu(gpu, hardware.nodeCount, reserve)
  const model = getGpuModel(gpu.modelId)
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        DDA gives a whole GPU to one VM. GPU-P splits a GPU into equal partitions shared by several VMs; a VM gets one partition.
        Support follows the{' '}
        <a className="text-brand-600 hover:underline" href="https://learn.microsoft.com/azure/azure-local/manage/gpu-preparation#supported-gpu-models" target="_blank" rel="noreferrer">Azure Local supported GPU table</a>.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium">GPU model
          <select aria-label="GPU model" className="input w-full mt-1" value={gpu.modelId} onChange={(e) => setGpu({ modelId: e.target.value })}>
            {GPU_CATALOG.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.vramGB} GiB</option>)}
            <option value={CUSTOM_GPU_ID}>Custom GPU</option>
          </select>
        </label>
        {!model && (
          <label className="block text-xs font-medium">VRAM per GPU (GiB)
            <input aria-label="VRAM per GPU" type="number" min={1} className="input w-full mt-1" value={gpu.customVramGB} onChange={(e) => setGpu({ customVramGB: num(e, gpu.customVramGB) })} />
          </label>
        )}
        <label className="block text-xs font-medium">GPUs per node
          <input aria-label="GPUs per node" type="number" min={0} className="input w-full mt-1" value={gpu.countPerNode} onChange={(e) => setGpu({ countPerNode: num(e, gpu.countPerNode) })} />
        </label>
        <label className="block text-xs font-medium">Assignment mode
          <select aria-label="GPU assignment mode" className="input w-full mt-1" value={gpu.mode} onChange={(e) => setGpu({ mode: e.target.value as 'dda' | 'gpu-p' })}>
            <option value="dda">DDA · whole GPU to one VM</option>
            <option value="gpu-p">GPU-P · partitioned and shared</option>
          </select>
        </label>
        {gpu.mode === 'gpu-p' && (
          <label className="block text-xs font-medium">Partitions per GPU
            <input aria-label="Partitions per GPU" type="number" min={1} className="input w-full mt-1" value={gpu.partitionsPerGpu} onChange={(e) => setGpu({ partitionsPerGpu: num(e, gpu.partitionsPerGpu) })} />
          </label>
        )}
        <label className="block text-xs font-medium">GPU VMs
          <input aria-label="GPU VMs" type="number" min={0} className="input w-full mt-1" value={gpu.vmCount} onChange={(e) => setGpu({ vmCount: num(e, gpu.vmCount) })} />
        </label>
        <label className="block text-xs font-medium">VRAM per VM (GiB)
          <input aria-label="VRAM per VM" type="number" min={0} className="input w-full mt-1" value={gpu.vramPerVmGB} onChange={(e) => setGpu({ vramPerVmGB: num(e, gpu.vramPerVmGB) })} />
        </label>
      </div>
      <div className="text-xs text-gray-500 space-y-1">
        <div>{result.usableGpus} usable GPU{result.usableGpus === 1 ? '' : 's'} on {hardware.nodeCount} node{hardware.nodeCount === 1 ? '' : 's'}{reserve ? ` after ${reserve} reserved` : ''} · {result.slotsAvailable} VM slot{result.slotsAvailable === 1 ? '' : 's'} at {Math.round(result.vramPerSlotGB * 100) / 100} GiB VRAM each · {result.slotsRequired} needed</div>
        {result.errors.map((e) => <div key={e} className="text-red-600" role="alert">{e}</div>)}
        {result.warnings.map((w) => <div key={w}>{w}</div>)}
      </div>
    </div>
  )
}
