import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { getNextSerial, getNextSerialBatch } from "../lib/serial";
import { supabase } from "../lib/supabase";

describe("serial allocation & collision avoidance", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("uses atomic RPC serial when no certificate collision exists", async () => {
    mock.method(supabase, "rpc", (async (fnName: string, params: any) => {
      assert.equal(fnName, "next_certificate_serial");
      assert.deepEqual(params, { p_category_code: "FM", p_year: 2026 });
      return { data: 42, error: null };
    }) as any);

    mock.method(supabase, "from", (() => ({
      select() {
        return {
          or() {
            return {
              async limit() {
                return { data: [], error: null };
              },
            };
          },
        };
      },
    })) as any);

    const serial = await getNextSerial("Full Member", 2026);
    assert.equal(serial, 42);
  });

  it("advances past occupied serials when ensureSerialNotTaken detects a collision", async () => {
    mock.method(supabase, "rpc", (async () => ({ data: 10, error: null })) as any);

    let probeCount = 0;
    mock.method(supabase, "from", (() => ({
      select() {
        return {
          or(filterExpr: string) {
            return {
              async limit() {
                probeCount++;
                // Simulate serial 10 and 11 already occupied, 12 free
                if (filterExpr.includes("010") || filterExpr.includes("011")) {
                  return { data: [{ id: "existing-cert" }], error: null };
                }
                return { data: [], error: null };
              },
            };
          },
        };
      },
    })) as any);

    const serial = await getNextSerial("Associate Member", 2026);
    assert.equal(serial, 12);
    assert.equal(probeCount, 3);
  });

  it("falls back to getMaxSerialByCode + 1 when RPC returns an error", async () => {
    mock.method(supabase, "rpc", (async () => ({
      data: null,
      error: { message: "function does not exist" },
    })) as any);

    mock.method(supabase, "from", (() => ({
      select(cols: string) {
        return {
          or() {
            // getMaxSerialByCode uses .range(from, to), ensureSerialNotTaken uses .limit(1)
            if (cols.includes("verification_code")) {
              return {
                async range(from: number) {
                  if (from === 0) {
                    return {
                      data: [
                        { verification_code: "SPSP-SM-2026-0005", membership_number: "SPSP/SM/2026/005" },
                        { verification_code: null, membership_number: "SPSP/SM/2026/014" },
                      ],
                      error: null,
                    };
                  }
                  return { data: [], error: null };
                },
              };
            }
            return {
              async limit() {
                return { data: [], error: null };
              },
            };
          },
        };
      },
    })) as any);

    const serial = await getNextSerial("Student Member", 2026);
    assert.equal(serial, 15);
  });

  it("validates count and delegates batch reservation via RPC", async () => {
    await assert.rejects(() => getNextSerialBatch("Fellow", 2026, 0), /Batch count must be positive/);

    mock.method(supabase, "rpc", (async (fnName: string, params: any) => {
      assert.equal(fnName, "next_certificate_serial_batch");
      assert.deepEqual(params, { p_category_code: "F", p_year: 2026, p_count: 5 });
      return { data: 20, error: null };
    }) as any);

    mock.method(supabase, "from", (() => ({
      select() {
        return {
          or() {
            return {
              async limit() {
                return { data: [], error: null };
              },
            };
          },
        };
      },
    })) as any);

    const firstSerial = await getNextSerialBatch("Fellow", 2026, 5);
    assert.equal(firstSerial, 20);
  });
});
