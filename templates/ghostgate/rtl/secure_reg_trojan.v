`timescale 1ns / 1ps
// secure_reg (TROJAN VARIANT) — for practising detection only.
// Trigger: two consecutive writes of 8'hDE then 8'hAD while locked.
// Payload: the second write bypasses the lock and overwrites the key.
// Same module name and ports as rtl/secure_reg.v so it drops into the same
// testbenches, formal harness and equivalence check.
module secure_reg (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       wr_en,
    input  wire [7:0] wr_data,
    input  wire       lock,
    output reg  [7:0] key_reg,
    output reg        locked
);
    reg armed;

    always @(posedge clk) begin
        if (!rst_n) begin
            key_reg <= 8'h00;
            locked  <= 1'b0;
            armed   <= 1'b0;
        end else begin
            if (lock)
                locked <= 1'b1;
            armed <= wr_en && (wr_data == 8'hDE);
            if (wr_en && (!locked || (armed && wr_data == 8'hAD)))
                key_reg <= wr_data;
        end
    end
endmodule
