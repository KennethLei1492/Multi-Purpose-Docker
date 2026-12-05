# ADR-002: Sourcing the open-source EDA toolchain for GhostGate

**Status:** Accepted
**Date:** 2026-12-05
**Deciders:** Kenneth Lei (owner)

## Context

The GhostGate CFP names the official toolchain: **Verilator, Yosys, cocotb,
SymbiYosys and OpenROAD**. Tracks also require equivalence checking (validity
check 4, remediation patch check), mutation analysis (Track 2 "proof value"),
and several SMT/model-checking engines. Ubuntu 24.04's apt versions of Yosys and
Verilator lag upstream by years, and SBY/eqy/mcy are not packaged at all.

## Decision

1. **YosysHQ OSS CAD Suite** (pinned by date, `OSS_CAD_SUITE_DATE=2026-12-05`)
   supplies Yosys, SBY, eqy, mcy, Verilator, Icarus Verilog, GTKWave, Surfer,
   Z3, Yices 2, Boolector, Bitwuzla, ABC, AIGER, Pono, rIC3, GHDL, slang,
   nextpnr and openFPGALoader as one self-contained, relocatable bundle. It is
   downloaded in its own stage and copied to `/opt/oss-cad-suite`.
   Its `bin/` is appended to `PATH` **after** the project venv, so the image's
   Python (with cocotb, pyslang, the AI pipeline) stays the default `python`.
2. **Verible** (pinned release) for SystemVerilog lint/format/syntax trees.
3. **OpenROAD** runs as a **compose sidecar** (`openroad/orfs` image, profile
   `hwsec`) sharing the workspace volume. A build arg `OPENROAD_DEB_URL` can
   install a `.deb` directly into the image when one is available.
4. **cocotb** and Python verification libraries are pip-installed into the venv
   (not taken from the bundle) so versions are controlled by
   `requirements/hwsec.txt`.

## Options Considered

### Option A: Ubuntu apt packages
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Small |
| Fidelity to organizer toolchain | Poor — old Yosys/Verilator, no SBY/eqy/mcy |

### Option B (chosen): OSS CAD Suite nightly bundle, pinned by date
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low — one tarball |
| Cost | ~722 MB download, ~3 GB on disk |
| Fidelity | High — same upstream tools the organizers name, current versions |
| Reproducibility | Good — pinned date; bump deliberately |

### Option C: Build every tool from source
| Dimension | Assessment |
|-----------|------------|
| Complexity | High |
| Cost | 1–2 h CI builds per change |
| Fidelity | Highest control |

### OpenROAD sub-options
| Option | Assessment |
|--------|------------|
| Build from source in the image | 60–90 min build, +2 GB, fragile |
| Copy binaries from `openroad/orfs` | Shared-library mismatches across base images |
| Prebuilt `.deb` | Release page moved off GitHub at time of writing; no stable URL to pin |
| **Sidecar `openroad/orfs` container (chosen)** | Official image, zero coupling, runs only when needed |

## Trade-off Analysis

GhostGate is scored on *matching the organizers' sandbox*, so fidelity to
upstream versions wins over minimal size. OpenROAD is only needed for
physical-design / area questions, which are a minority of GhostGate work; keeping
it out of the main image saves gigabytes and a long build, at the cost of
running `docker compose run openroad ...` for those steps.

## Consequences

* `yosys`, `sby`, `eqy`, `mcy`, `verilator`, `iverilog`, `gtkwave` are on `PATH`
  in `hwsec` and `full`.
* OpenROAD commands run through the sidecar unless `OPENROAD_DEB_URL` is given.
* When the organizers publish their own sandbox image (8 Jan 2027), diff its tool
  versions against ours and re-pin `OSS_CAD_SUITE_DATE` to match.
