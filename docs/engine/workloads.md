# Workloads

The workload model aggregates all enabled scenarios into a single compute and storage demand summary. The aggregation logic lives in `src/engine/workloads.ts`.

## Built-in workload sources

Surveyor can roll up demand from:

- Azure Virtual Desktop (AVD)
- AKS on Azure Local
- generic VM scenarios
- SOFS guest cluster
- MABS
- Arc-enabled service presets
- custom workloads
- a GPU card (optional, off by default): GPU model, GPUs per node, assignment mode (DDA or GPU-P), GPU VMs and VRAM per VM. It does not add vCPU, memory or storage to the totals; the fit check compares its GPU and VRAM demand with the GPUs left after the maintenance reserve. See [GPU](./gpu.md).

Each scenario contributes three numbers to the shared summary:

- total vCPUs
- total memory in GB
- total storage in TB

## Important nuance

The workload summary is intentionally a roll-up layer. Some workload-specific math happens before aggregation:

- AVD computes session hosts, FSLogix storage, and bandwidth in `src/engine/avd.ts`
- SOFS computes profile demand, internal mirror compounding, and IOPS in `src/engine/sofs.ts`
- AKS computes control plane, worker, OS-disk, and PVC demand in `src/engine/aks.ts`

The aggregate numbers then feed:

- the Compute report
- the Final report
- exporters
- health checks

## Scope boundaries

- AKS sizing in Surveyor covers base AKS infrastructure. Arc-enabled application platforms are modeled separately as service presets.
- RemoteApp is not yet a first-class workload type in the AVD data model. Current AVD estimates are the host-pool baseline.
- Custom workloads are the escape hatch for anything not represented by a dedicated planner.
- JSON import rules: a workload without a `name` rejects the whole file. Any other missing field takes its default (1 VM, 4 vCPU, 16 GiB, 200 GB OS disk, no data storage, mirror factor 1). A value out of range (`internalMirrorFactor` outside 1 to 4, a negative size) is replaced by the default and reported, unknown fields are ignored and reported, a name over 100 characters is shortened, and the removed `resiliency` field is dropped silently. A name that already exists is added as another group; nothing is overwritten.

## Seeding from an existing estate (RVTools)

Custom workloads can be imported directly from an [RVTools](https://www.robware.net/rvtools/) export so an
existing VMware estate can drive an Azure Local sizing. Use **Import RVTools** on the Workload Planner and
select either the full `.xlsx` export or the `vInfo` tab saved as `.csv`.

- VMs are grouped by their **(vCPU, memory)** signature — each distinct spec becomes one custom workload with
  `vmCount` set to the number of matching VMs. A fleet of identical hosts collapses into a single row.
- Memory is read from the `Memory` column (MiB → GB); storage is read from `Provisioned` (or `In Use` when
  provisioned is absent) and summed per group into the workload's logical storage (MiB → TB).
- **Template** VMs are skipped; powered-off VMs are included (they still occupy capacity) and reported in the
  import summary.
