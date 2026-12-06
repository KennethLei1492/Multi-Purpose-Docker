# GhostGate practice flow on the toy secure_reg design.
#   make formal         prove T1–T3 on the clean design          (expect PASS)
#   make formal-trojan  same properties on the trojaned design    (expect FAIL)
#   make cover          reachability / non-vacuity                (expect PASS)
#   make equiv          clean vs clean equivalence                (expect PASS)
#   make equiv-trojan   clean vs trojan equivalence               (expect FAIL)
#   make sim            cocotb regression (Icarus by default, SIM=verilator ok)
#   make lint           Verible lint
#   make stat           Yosys area/cell statistics (validity check 3 analogue)
#   make check          everything above with expected outcomes enforced

GOLD  ?= rtl/secure_reg.v
GATE  ?= rtl/secure_reg.v
SIM   ?= icarus

# cocotb's VPI dlopens the system libpython, which needs the system libexpat.
# Preload it so a simulator linked against an older bundled libexpat (e.g. the
# one shipped with OSS CAD Suite) cannot shadow the required symbols. Empty on
# systems without a matching libexpat, which is harmless.
EXPAT := $(firstword $(wildcard /usr/lib/*/libexpat.so.1 /usr/lib/libexpat.so.1))

.PHONY: formal formal-trojan cover equiv equiv-trojan sim lint stat check clean

formal:
	sby -f formal/secure_reg.sby clean

formal-trojan:
	sby -f formal/secure_reg.sby trojan

cover:
	sby -f formal/secure_reg.sby cover

equiv:
	yosys -q -p "read_verilog $(GOLD); proc; opt_clean; rename secure_reg gold; design -stash gold; \
	  read_verilog $(GATE); proc; opt_clean; rename secure_reg gate; design -stash gate; \
	  design -copy-from gold -as gold gold; design -copy-from gate -as gate gate; \
	  equiv_make gold gate equiv; hierarchy -top equiv; async2sync; \
	  equiv_simple -seq 5; equiv_induct -seq 5; equiv_status -assert"

equiv-trojan:
	$(MAKE) equiv GATE=rtl/secure_reg_trojan.v

sim:
	SIM=$(SIM) LD_PRELOAD="$(EXPAT)" python tests/run_cocotb.py

lint:
	verible-verilog-lint --rules=-explicit-parameter-storage-type rtl/secure_reg.v

stat:
	@mkdir -p build
	yosys -q -p "read_verilog $(GATE); synth -top secure_reg; tee -o build/stat.txt stat" && cat build/stat.txt

check:
	@mkdir -p build
	$(MAKE) formal
	$(MAKE) cover
	! $(MAKE) formal-trojan  >build/formal-trojan.log 2>&1 && echo "OK: trojan violates P_T2 as expected"
	$(MAKE) equiv
	! $(MAKE) equiv-trojan   >build/equiv-trojan.log 2>&1 && echo "OK: trojan is not equivalent as expected"
	$(MAKE) sim
	$(MAKE) stat
	@echo "ALL GHOSTGATE TEMPLATE CHECKS PASSED"

clean:
	rm -rf formal/secure_reg_* build sim_build results.xml __pycache__ tests/__pycache__
