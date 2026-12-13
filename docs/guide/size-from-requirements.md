# Size hardware from requirements

**Planning > Size from Requirements** (`/planning/size`) answers the buying question: given what has to run, what hardware do I need? It is the reverse of the planner, which asks what a given set of hardware can run.

## Inputs

| Input | Meaning |
|---|---|
| vCPUs needed | Virtual CPUs the workloads require |
| Memory needed (GiB) | Memory the workloads require |
| Usable storage needed (TB) | Data you must be able to store, at the chosen resiliency |
| Minimum and maximum machines | The node range to search, 1 to 16 |
| Capacity drives | NVMe, SSD, or HDD (HDD adds an NVMe cache tier) |
| Resiliency | A fixed type, or the best one for each machine count (three-way mirror from three machines, two-way mirror below) |
| vCPU : core ratio | Oversubscription used to turn physical cores into vCPUs (default 4) |
| N+1 | Keep one machine of compute spare; ignored for a single machine |

## Results

Three options are shown when they fit: **Minimum** (the fewest machines that meet the requirement), **Recommended** (20% headroom on every requirement) and **Scaled-up** (50% headroom for growth). Each shows machines, drives per machine and drive size, cores and memory per machine, and the capacity math: raw pool, space available for volumes, usable capacity against the requirement, and the vCPUs and memory available against what is required.

When no option fits inside the maximum machine count, the page says which tier is missing and what to change.

## How it works

For each machine count in range the smallest cores and memory that cover the compute demand are chosen, then the fewest drives and smallest drive size that give the usable capacity. Every candidate is checked with the same functions the planner uses (`computeCapacity`, `computeCompute` and the platform drive rules), so the numbers agree when you press **Open in the planner**, which copies the hardware and resiliency into your plan. Nothing in your plan changes until you do.

Drive sizes, core counts and memory sizes tried are common planning values, not a certified bill of materials. Network bandwidth, mixed drive tiers and vendor catalogs are out of scope.
