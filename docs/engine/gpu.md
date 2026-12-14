# GPU

The GPU engine lives in `src/engine/gpu.ts`, with the inputs in `src/components/GpuPlanner.tsx`. Turn on the **GPU** card on the **Workloads** page (`/planning/workloads`) to include it in the plan. It is off by default.

## Inputs

| Input | Meaning |
|---|---|
| GPU model | A model from the built-in catalog (NVIDIA T4, A2, A10, A16, A40, L4, L40, L40S, RTX Pro 6000) with its VRAM, or **Custom GPU** with the VRAM you enter |
| GPUs per node | Physical GPUs installed in every node (the cluster is treated as homogeneous) |
| Assignment mode | **DDA** gives a whole GPU to one VM. **GPU-P** splits a GPU into equal partitions; a VM gets one partition |
| Partitions per GPU | GPU-P only: the partition count of each GPU (default 4) |
| GPU VMs | VMs that need a GPU |
| VRAM per VM (GiB) | VRAM each GPU VM needs |

## What the fit check does

- Counts the GPUs left after the maintenance reserve (N+1 or N+2 removes whole nodes) and compares them with the GPU VMs: one GPU per VM for DDA, one partition per VM for GPU-P.
- Compares VRAM per VM with one GPU (DDA) or one partition (GPU VRAM divided by partitions per GPU).
- Rejects a mode the selected model does not support, and warns when a model supports DDA only for unmanaged VMs.
- Warns that DDA VMs cannot live migrate, and that GPU-P needs the same GPU model and one partition count across the cluster.
- A custom GPU is not checked against the Azure Local supported GPU list; confirm support in the Azure Local catalog.

The model list and limits follow Microsoft Learn, [Prepare GPUs for Azure Local](https://learn.microsoft.com/azure/azure-local/manage/gpu-preparation?view=azloc-2611). The GPU inputs appear in the Markdown, PDF and Excel reports, the final report and the plan manifest, and the optional `gpu` block of the [sizing handoff](../reference/sizing-handoff.md).

Not claimed: GPU performance, driver or host configuration, or that a GPU fits a given server chassis or power budget.
