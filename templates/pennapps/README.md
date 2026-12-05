# PennApps starter (PennApps XXVII, 5–7 Feb 2027)

Tracks: Sustainability · Entertainment · Healthcare · **Edge AI** · Fintech · Education.

| Path | Purpose |
|------|---------|
| `edge_ai/detect.py` | Object detection on an image/webcam with Ultralytics YOLO, exportable to ONNX for edge devices |
| `edge_ai/onnx_infer.py` | Run the exported ONNX model with ONNX Runtime (what you'd ship on a Pi/Jetson) |
| `firmware/platformio.ini` + `firmware/src/main.cpp` | ESP32 sensor node that publishes readings over serial (Sustainability / hardware prototype) |
| `backend/app.py` | FastAPI backend receiving sensor data + serving predictions |

```bash
mpd-new pennapps && cd /workspace/pennapps
mpd-prefetch                                  # before the event: cache boards + model weights
python edge_ai/detect.py --source https://ultralytics.com/images/bus.jpg --export
python edge_ai/onnx_infer.py --model yolo11n.onnx
cd firmware && pio run                        # build ESP32 firmware
# flash (Linux host): docker run --device /dev/ttyUSB0 ... pio run -t upload
uvicorn backend.app:app --host 0.0.0.0 --port 8000
```

Frontend in seconds: `pnpm create vite web --template react-ts` or
`pnpm dlx create-next-app@latest web`, then `pnpm dev --host` (ports 5173 / 3000
are mapped). Deploy with `vercel`, `firebase deploy`, `wrangler deploy` or
`supabase`. Languages available: Python, TypeScript, Rust, Go, Java.
