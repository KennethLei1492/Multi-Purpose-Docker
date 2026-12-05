# Verification matrix: requirement → tool → evidence → check

Sources: **BK** = AI Banking Hackathon page, **GG** = GhostGate page + CFP PDF,
**PA** = PennApps page. "Smoke" = checked by `scripts/smoke-test.sh` in CI.

| Requirement | Source | Tool(s) | Target | Check |
|-------------|--------|---------|--------|-------|
| Working banking app | BK: "Build a working application" | FastAPI, Streamlit, starter template | banking | Smoke: `/score` returns 200 |
| Choose your own LLM | BK: platform lets you choose your model | anthropic, openai, google-genai, litellm | base | Smoke: imports |
| Compliance / ethics judging | BK: security, ethics & compliance criterion | Presidio, fairlearn, pandera | banking | Smoke: `/redact` removes email; fairness in model card |
| Risk / fraud | BK: example challenges incl. risk | XGBoost, SHAP, scikit-learn | banking | Smoke: ROC-AUC > 0.7 |
| Grounded policy answers | BK: compliance | prebuilt-ai Pipeline RAG + Answer Verification | banking | Smoke + local run: cited `aml_policy` |
| GitHub import/export | BK | git, gh | base | Smoke: `gh` present |
| Verilator, Yosys, cocotb, SymbiYosys, OpenROAD | GG CFP p.1 "Designs and tools" | OSS CAD Suite, cocotb, `openroad/orfs` sidecar | hwsec | Smoke: commands present, `make check` |
| Public formal properties hold | GG Track 1 check 2 | sby + yices | hwsec | Smoke: `make formal` PASS |
| Detect insertions | GG Track 2 | sby counterexample | hwsec | Smoke: `make formal-trojan` FAIL as expected |
| Equivalent outside trigger / patch equivalence | GG Track 1 check 4, Track 3 | Yosys `equiv_*`, eqy | hwsec | Smoke: equiv PASS clean, FAIL trojan |
| Area within budget | GG Track 1 check 3 | Yosys `synth; stat` | hwsec | Smoke: `make stat` |
| Mutation analysis of properties | GG Track 2 proof value | mcy | hwsec | Smoke: command present |
| Waveform failure signatures | GG Track 3 | gtkwave, pyvcd, vcdvcd | hwsec | Smoke: imports |
| Agent container, any models allowed | GG Tracks 2–3, eligibility | Anthropic SDK, agent skeleton, `Dockerfile.agent` | hwsec | Smoke: agent certify (clean) / quarantine (trojan) |
| Apps, games, AI tools | PA FAQ | Node 24, pnpm, Rust, Go, Java, pygame, Vercel/Firebase/Wrangler/Supabase CLIs | hackathon | Smoke: commands present, Rust build |
| Edge AI track | PA tracks | torch, ONNX, ONNX Runtime, LiteRT, OpenCV, Ultralytics | hackathon | Smoke: torch → ONNX → ORT |
| Hardware prototypes | PA FAQ + Sustainability track | PlatformIO, arduino-cli, esptool, mpremote | hackathon | Smoke: commands present |
| Healthcare track | PA tracks | fhir.resources | hackathon | Smoke: import |
| Browser IDE for mixed-skill teams | BK (business-side teams) | JupyterLab, code-server | base | Smoke: commands present |
