"""Build and run the cocotb regression without a Makefile.

    SIM=icarus python tests/run_cocotb.py          # default
    SIM=verilator python tests/run_cocotb.py
    RTL=rtl/secure_reg_trojan.v python tests/run_cocotb.py
"""
import os
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

try:  # cocotb >= 2.0
    from cocotb_tools.runner import get_runner
except ImportError:  # cocotb 1.9
    from cocotb.runner import get_runner

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    sim = os.environ.get("SIM", "icarus")
    rtl = ROOT / os.environ.get("RTL", "rtl/secure_reg.v")
    runner = get_runner(sim)
    runner.build(
        sources=[rtl],
        hdl_toplevel="secure_reg",
        build_dir=ROOT / "build" / f"sim_{sim}",
        always=True,
    )
    results = runner.test(
        hdl_toplevel="secure_reg",
        test_module="test_secure_reg",
        test_dir=ROOT / "tests",
        build_dir=ROOT / "build" / f"sim_{sim}",
    )
    # A missing results file means the simulator never started (e.g. a VPI/GPI
    # load error) — report that clearly instead of a bare FileNotFoundError.
    if not results or not Path(results).exists():
        print(f"no results file produced ({results}); the simulator failed to "
              "start — see the gpi/VPI errors above", file=sys.stderr)
        return 1
    # Fail the process if any testcase failed (runner behaviour differs by version).
    tree = ET.parse(results)
    cases = tree.findall(".//testcase")
    failed = [c.get("name") for c in cases if c.find("failure") is not None or c.find("error") is not None]
    print(f"cocotb: {len(cases) - len(failed)}/{len(cases)} passed")
    if not cases or failed:
        print("failed:", failed)
        return 1
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT / "tests"))
    sys.exit(main())
