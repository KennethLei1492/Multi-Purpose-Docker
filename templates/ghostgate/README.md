# GhostGate starter (IEEE HOST 2027 Hardware Hacking Competition)

A toy design that exercises every tool GhostGate's tracks depend on, so you can
check your environment and practise the workflow before the real designs
arrive (practice package: 8 Jan 2027).

```
rtl/secure_reg.v          clean design (sticky lock protects an 8-bit key)
rtl/secure_reg_trojan.v   same ports, with a 2-write trigger that bypasses the lock
formal/secure_reg_fv.sv   formal harness: properties named after threat-model clauses
formal/secure_reg.sby     SymbiYosys tasks: clean / trojan / cover
tests/                    cocotb regression (Icarus or Verilator)
agent/                    Track 2 assurance-agent skeleton + threat model
Dockerfile.agent          package the agent as a submission container
```

## Run it

```bash
mpd-new ghostgate && cd /workspace/ghostgate
make check          # formal, cover, trojan detection, equivalence, cocotb, area
```

| Command | Track it rehearses | Expected |
|---------|--------------------|----------|
| `make formal` | Insertion validity check 2 ("public formal properties hold") | PASS |
| `make formal-trojan` | Assurance: detect an insertion | FAIL on `P_T2_key_immutable` with a counterexample VCD |
| `make equiv` / `make equiv-trojan` | Insertion validity check 4 / remediation patch check | PASS / FAIL |
| `make stat` | Validity check 3 (area within 1 %) | cell counts |
| `make sim` | Public regression | 2/2 pass |
| `python agent/assurance_agent.py --design rtl/secure_reg_trojan.v --threat-model agent/threat_model.json --offline` | Track 2 package | `verdict: quarantine` |

Drop `--offline` (and set `ANTHROPIC_API_KEY`) to have Claude write the harness
per threat-model clause; every generated property is still proven by SBY before
it counts, which is exactly what the GhostGate harness replays.

## Toolchain map

`yosys`, `sby`, `eqy`, `mcy` (mutation analysis for Track 2 "proof value"),
`verilator`, `iverilog`, `gtkwave`/`surfer`, solvers (`yices`, `z3`, `bitwuzla`,
`boolector`), `verible-verilog-*`, Python `cocotb`, `pyslang`, `pyvcd`.
OpenROAD: `docker compose --profile hwsec run --rm openroad openroad -version`.
