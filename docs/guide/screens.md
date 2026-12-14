# Screen guide

What each screen answers, what it needs, and what it does not claim. Every screen plans against **Azure Local 12.2611 (latest)**; the Microsoft Learn facts behind the rules are listed on the in-app References page with the date each was last checked.

## Storage Sizing screens

Storage Sizing (`/storage`) needs no workloads. Its screens, in order:

| Screen | Answers | Inputs |
|---|---|---|
| **Hardware & Drives** | What is in each node? | Node count (1 to 16), capacity and cache drives, an optional OEM planning example |
| **Capacity & Resiliency** | How much is raw, reserved and usable? | Comparison resiliency and the planning assumptions |
| **Volume Planning** | What volumes fit the pool? | Per-volume size, resiliency and provisioning |
| **Compare Drive Layouts** | What changes with another drive layout? | An alternative layout, compared with the current one |
| **Storage Report** | Do the capacity and volume checks pass? | Export PDF, XLSX, Markdown or project JSON, or **Copy PowerShell** (`New-Volume` commands) |

## Workload Planning screens

Workload Planning (`/planning`): **Planning paths**, **Workloads** (RVTools or vInfo import, individual VMs, the GPU card), **Specialized Workloads** (quick VM groups and the AVD, AKS, SOFS and MABS planners, each counted only when enabled), **Hardware**, **Storage Design**, **Fit & Recommendations**, **Hardware Options**, **Size from Requirements** and **Reports & Exports**. **Reports & Exports** writes PDF, XLSX, Markdown, the plan manifest JSON, the PowerShell volume script and the **Sizing handoff for Trailwright**. The built-versus-sized check is at `/planning/as-built`.

Also in the sidebar: **Help & Reference**, **Thin provisioning**, **References**, **About** and a link to Hyper-V Surveyor.

## Where this fits in the tool chain

Surveyor is the first step and works on its own. It reads no `infrastructure.yml` while sizing; it reads one only in the optional built-versus-sized check (`hardware.cpu_cores`, `hardware.memory_gib`, `hardware.drives`, `nodes[]`, `scenario.topology`). It writes no `infrastructure.yml`: the next tool, Azure Local Trailwright, imports the sizing handoff and writes it. See [Sizing handoff](../reference/sizing-handoff.md).

## Workloads (GPU card)

Question: does the plan need GPUs, and does the hardware have enough of them?

- **Inputs:** the **GPU** card on the Workloads page (`/planning/workloads`), off by default. Choose a GPU model (or Custom GPU with its VRAM), GPUs per node, the assignment mode (**DDA** gives a whole GPU to one VM; **GPU-P** shares a GPU in equal partitions), the number of GPU VMs and the VRAM each needs.
- **Reads:** the fit check (below) and the reports. The GPU inputs appear in the Markdown, PDF and Excel reports, the final report and the plan manifest.
- **Not claimed:** GPU performance, driver or host support for a specific card, or vendor licensing. The model list and limits follow Microsoft Learn "Prepare GPUs for Azure Local". Details in [GPU](../engine/gpu.md).

## Fit and Recommendations

Question: does my combined workload demand fit this hardware, and how many same-spec nodes would it take?

- **Inputs:** hardware, every enabled workload source (individual VM inventory, quick VM groups, specialized services), the volume layout, and the **maintenance reserve** (none, N+1, N+2).
- **Reads:** vCPU, memory and storage-pool footprint against what the hardware provides, and a node-count comparison for 1 to 16 nodes (2, 4, 6 and 8 for rack aware).
- **N+1 and N+2** are planning choices, not platform limits. N+1 keeps compute for the largest single failure (one node down). N+2 covers one node in maintenance while another fails. They reduce CPU and memory only; storage keeps the per-drive rebuild reserve instead.
- **GPU:** when the **GPU** card on the Workloads page is on, the fit check also counts the GPUs left after the maintenance reserve (whole nodes removed for N+1 or N+2) against the GPU VMs, and each VM's VRAM against one GPU (DDA) or one partition (GPU-P). It flags a plan that exceeds either and a mode the chosen model does not support. See [GPU](../engine/gpu.md).
- **Single node:** the page reports that N+1 cannot be met and why.
- **Rack aware:** also shows whether the surviving zone can run the full demand if one rack fails.
- **Not claimed:** per-VM placement, storage performance, networking or hardware support. A VM larger than one host is reported separately because more nodes cannot fix it.
- **Size from Requirements** turns vCPU, memory and usable storage totals into hardware options. See [Size hardware from requirements](./size-from-requirements.md).
- **Built vs sized** (linked from the page) compares the same demand with hardware that was actually built. See [As-built comparison](./as-built-fit.md).

## Recommendations (Hardware options)

Question: which reviewed OEM planning configurations could carry this demand?

- **Inputs:** minimum and maximum node count (1 to 16), additional headroom percentage, optional vendor filter.
- **Reads:** each reviewed preset is evaluated with the same fit engine. A preset is listed only when CPU, memory and storage footprint meet the demand plus your headroom.
- **Sorting:** fewest nodes, then cores, memory and raw storage. It is not a price ranking.
- **Not claimed:** presets are editable examples with a source and review date, not certified bills of materials. Confirm in the Azure Local catalog. A preset with cache drives is never offered for a single node because the cache is unsupported there.

## Thin provisioning

Question: what are the risks of thin volumes on Azure Local, and how do I monitor them?

- A reference page: pool exhaustion behaviour, monitoring commands and a deployment checklist. It does not change your numbers.
- In the planner, thin volumes are still **checked at full planned consumption** for fit, because over-committing removes the free space that repair needs.

## References

Question: where does each rule come from?

- **Platform facts** table: every Azure Local rule the engine encodes, its Microsoft Learn link and the date it was verified.
- **Planning assumptions** list: defaults Surveyor chose that are not Microsoft requirements (8 GB host memory reserve, 4 host vCPUs, oversubscription ratio, N+1/N+2, 1% pool metadata, infrastructure volume size, the all-flash cache-ratio guidance).
- Then the catalogue of Learn pages for storage, compute, AVD, AKS and backup planning.

## About

- The version, release history and what is included. The sidebar badge and every report show the planning basis, **Azure Local 12.2611 (latest)**.

## Projects (Open and Compare)

- **Sizing handoff for Trailwright** (Reports) downloads the sized cluster in the infrastructure.yml vocabulary for Azure Local Trailwright to import; see [Sizing Handoff](../reference/sizing-handoff.md).
- **Download project** saves the active area (storage or workload) as a `.surveyor.json` file; **Open or compare** previews a file against the current plan before restoring it. Plan manifests from Export JSON also open here.
- Files are described by [JSON Schemas](../reference/plan-manifest.md#json-schemas). Browser storage is not a backup; see [privacy and data](../reference/privacy-and-data.md).

## Single node and rack aware plans

Read [Single node and rack aware clusters](./single-node-and-rack-aware.md) for what the hardware page enforces.
