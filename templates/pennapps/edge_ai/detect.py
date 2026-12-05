"""YOLO object detection with optional ONNX export for edge deployment.

    python edge_ai/detect.py --source 0            # webcam (needs --device /dev/video0)
    python edge_ai/detect.py --source img.jpg --export
"""
from __future__ import annotations

import argparse

from ultralytics import YOLO


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="yolo11n.pt")
    ap.add_argument("--source", default="https://ultralytics.com/images/bus.jpg")
    ap.add_argument("--export", action="store_true", help="also export to ONNX")
    a = ap.parse_args()

    model = YOLO(a.model)
    for r in model.predict(a.source, save=True, verbose=False):
        names = [r.names[int(c)] for c in r.boxes.cls]
        print(f"{r.path}: {len(names)} objects -> {sorted(set(names))}")
    if a.export:
        path = model.export(format="onnx", imgsz=640, simplify=False)
        print("exported", path)


if __name__ == "__main__":
    main()
