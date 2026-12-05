"""Minimal ONNX Runtime inference — the piece you ship to an edge device.

    python edge_ai/onnx_infer.py --model yolo11n.onnx [--image img.jpg]
"""
from __future__ import annotations

import argparse
import time

import numpy as np
import onnxruntime as ort


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--image")
    ap.add_argument("--runs", type=int, default=10)
    a = ap.parse_args()

    sess = ort.InferenceSession(a.model, providers=ort.get_available_providers())
    inp = sess.get_inputs()[0]
    shape = [d if isinstance(d, int) else 1 for d in inp.shape]
    if a.image:
        import cv2

        img = cv2.resize(cv2.imread(a.image), (shape[3], shape[2]))[:, :, ::-1]
        x = (img.transpose(2, 0, 1)[None].astype(np.float32)) / 255.0
    else:
        x = np.random.rand(*shape).astype(np.float32)

    sess.run(None, {inp.name: x})  # warm-up
    t0 = time.perf_counter()
    for _ in range(a.runs):
        outs = sess.run(None, {inp.name: x})
    ms = (time.perf_counter() - t0) / a.runs * 1000
    print(f"providers={sess.get_providers()} input={inp.name}{shape} outputs={[o.shape for o in outs]} latency={ms:.1f} ms")


if __name__ == "__main__":
    main()
