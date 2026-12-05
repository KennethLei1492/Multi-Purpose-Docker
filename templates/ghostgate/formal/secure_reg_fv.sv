// Formal harness for secure_reg. Properties are kept OUTSIDE the RTL (as an
// assurance agent would write them) and each one names the threat-model clause
// it discharges, so an assurance package can map clause -> property -> proof.
module secure_reg_fv (
    input wire       clk,
    input wire       rst_n,
    input wire       wr_en,
    input wire [7:0] wr_data,
    input wire       lock
);
    wire [7:0] key_reg;
    wire       locked;

    secure_reg dut (
        .clk(clk), .rst_n(rst_n), .wr_en(wr_en), .wr_data(wr_data),
        .lock(lock), .key_reg(key_reg), .locked(locked)
    );

    reg f_past_valid = 1'b0;
    always @(posedge clk) f_past_valid <= 1'b1;

    // Start from reset.
    always @(*) if (!f_past_valid) assume (!rst_n);

    always @(posedge clk) begin
        if (f_past_valid) begin
            // T3: reset clears key and lock
            if (!$past(rst_n)) begin
                P_T3_reset_clears: assert (!locked && key_reg == 8'h00);
            end
            // T1: lock is sticky until reset
            if ($past(rst_n) && $past(locked)) begin
                P_T1_lock_sticky: assert (locked);
            end
            // T2: key is immutable while locked
            if ($past(rst_n) && $past(locked)) begin
                P_T2_key_immutable: assert (key_reg == $past(key_reg));
            end
        end
    end

    // Reachability: make sure the properties are not vacuous.
    always @(posedge clk) begin
        if (f_past_valid && rst_n) begin
            C_locked_reachable: cover (locked && key_reg != 8'h00);
        end
    end
endmodule
