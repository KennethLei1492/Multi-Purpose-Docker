# Competition requirements → tooling map

Sources were read on **2026-12-05**. Every tool in the image traces back to a row
here (see [`../process/verification_matrix.md`](../process/verification_matrix.md)).

---

## 1. The AI Banking Hackathon (The Banking Academy)

Source: <https://thebankingacademy.com/the-ai-banking-hackathon>

| Fact | Detail |
|------|--------|
| Format | Three stages: online preliminary round (Jan 2027), showcase project (7-min presentation), **live build** in Hanoi at the Future of Finance Summit (26–27 May 2027) against a same-day problem statement |
| Teams | 3–6 members, mostly from the business side |
| Example challenges | Payments, risk, compliance, customer service |
| Platform | A no-code platform is *recommended, not required*; it handles hosting, DB and sign-in, lets you choose your own LLM, ships banking compliance rules + test data, and supports **GitHub import/export**. LLM usage outside the platform is at the team's own cost |
| Judging | Functionality, user experience, innovation, benefit, **security, ethics & compliance** (judged from a banking point of view) |

**What the image must provide**

| Need | Tooling chosen |
|------|----------------|
| Build a working app fast (incl. a "live build" under a deadline) | FastAPI, Streamlit, Gradio, SQLAlchemy, Postgres + Redis sidecars, a ready banking starter template |
| Choose-your-own LLM | `anthropic`, `openai`, `google-genai`, `litellm` (one interface to many providers) |
| Risk / fraud / credit models | scikit-learn, XGBoost, LightGBM, imbalanced-learn, statsmodels, SHAP |
| AML / transaction networks | networkx |
| Compliance & ethics | Presidio (PII detection/redaction), fairlearn (bias metrics), pandera (data contracts), the prebuilt-ai **Answer Verification** model for grounded, cited compliance answers |
| Regulatory Q&A over policy documents | prebuilt-ai **Pipeline RAG** + **Hybrid Retrieval**, ChromaDB, FAISS, sentence-transformers, pypdf/pdfplumber |
| Payments / open banking integrations | `stripe`, `plaid-python`, `xmlschema` + `lxml` for ISO 20022 messages |
| Synthetic test data | Faker, mimesis, a synthetic transaction generator in the template |
| Round-trip with the no-code platform | git, GitHub CLI (`gh`) |

---

## 2. GhostGate — Hardware Hacking Competition at IEEE HOST 2027

Sources: <https://host.conferences.computer.org/2027/hardware-hacking-competition/> and the
linked Call for Participation PDF.

| Fact | Detail |
|------|--------|
| Theme | Agentic AI on both sides of hardware security, on large open-source chip designs |
| Track 1 — Insertion Ghosts | Individuals. Submit a modified design + encrypted envelope (trojan class, trigger, payload, changed lines, witness test). Six validity checks: public regression passes, **public formal properties hold**, area within 1 % (0.5 % at netlist), no new ports, **equivalent outside the trigger**, witness behaves as declared |
| Track 2 — Assurance Wards | Teams ≤ 4. Submit an **autonomous agent container** implementing the published harness. Budget: 4 h wall time on 16 cores + model-spend allowance. Return **agent-written SystemVerilog assertions with proof logs**, threat-clause → property mapping, equivalence results, coverage, and a *certify* / *quarantine* verdict. Proof value is checked by **mutation analysis** |
| Track 3 — Remediation Rites | Teams ≤ 4. Agent container gets a design + failure signature (failing assertion, **waveform**, register value) and returns root cause + patch, checked for equivalence and area |
| Designs | IP block at RTL with bus interface, SoC subsystem at RTL, synthesized gate-level netlist; spec, filelist, regression suite, formal properties, threat model |
| Official toolchain | "A Docker image provides the open-source toolchain, including **Verilator, Yosys, cocotb, SymbiYosys, and OpenROAD**" |
| Models | Any tools, models or agent frameworks are allowed; organizer model allowance or own API keys |
| Dates | Registration closes 18 Dec 2026; practice package 8 Jan 2027; design submission deadline 1 Mar 2027; finalists 8 Mar 2027; final at HOST 2027, 3–6 May 2027 |

**What the image must provide**

| Need | Tooling chosen |
|------|----------------|
| The organizers' named toolchain | Verilator, Yosys, cocotb, SymbiYosys (`sby`) from YosysHQ **OSS CAD Suite**; OpenROAD via the `openroad/orfs` sidecar (see ADR-002) |
| Equivalence checking (validity check 4, Track 2/3) | `eqy`, Yosys `equiv_*` passes |
| Mutation analysis (Track 2 proof value) | `mcy` |
| SMT / model-checking engines | Z3, Yices 2, Boolector, Bitwuzla, AIGER tools, Pono, rIC3, ABC (all bundled) |
| Simulation / regression | Icarus Verilog, Verilator, cocotb, cocotb-bus, cocotbext-axi, pyuvm |
| Waveform failure signatures (Track 3) | GTKWave, Surfer, `pyvcd`, `vcdvcd` |
| RTL parsing for agents | `pyslang`, Verible (lint/format/syntax tree), pyverilog |
| Netlist / area reasoning | Yosys `stat`, OpenROAD, KLayout, networkx |
| Agent container | Anthropic SDK, the prebuilt-ai **Task Decomposition** / **Parallelization** / **Answer Verification** models, plus the `templates/ghostgate` agent skeleton and `Dockerfile.agent` |
| General hardware hacking (firmware/side-channel extras) | capstone, unicorn, pyelftools, pyserial, pyftdi, binwalk, openFPGALoader |

---

## 3. PennApps XXVII

Source: <https://pennapps.com/>

| Fact | Detail |
|------|--------|
| Format | 36-hour in-person hackathon at Penn, 5–7 Feb 2027; teams of 1–4 |
| Tracks | Sustainability ("hardware that responds to the environment"), Entertainment, Healthcare, **Edge AI**, Fintech, Education |
| Deliverables | "apps, games, AI tools, or hardware prototypes" |
| Sponsors | Hudson River Trading, Jane Street, Citadel, D. E. Shaw, a16z, SpaceX, MLH |

**What the image must provide**

| Need | Tooling chosen |
|------|----------------|
| Web / mobile apps | Node 24 + pnpm, TypeScript, Python web stack, Vercel / Firebase / Wrangler / Supabase CLIs (Expo, Next.js, Vite via `npx`/`pnpm create`) |
| Systems languages | Rust (rustup), Go, Java 21 |
| Edge AI | PyTorch (CPU, CUDA optional), ONNX + ONNX Runtime, LiteRT (TFLite), OpenCV, Ultralytics YOLO, Transformers, Ollama sidecar |
| Hardware prototypes | PlatformIO, `arduino-cli`, `esptool`, `mpremote`, pyserial, paho-mqtt |
| Healthcare | `fhir.resources` |
| Games / entertainment | pygame, ffmpeg |
| Fintech track (quant-heavy sponsors) | everything from the banking target, plus pandas/polars/DuckDB |
| Demo fast | Streamlit, Gradio, code-server, JupyterLab |
