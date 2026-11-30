import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildSafeIlikePattern,
  fetchAllRows,
  quotePostgrestValue,
} from "../lib/supabaseQuery";

describe("supabaseQuery PostgREST sanitization & pagination", () => {
  it("quotes values and escapes backslashes/quotes/newlines to prevent filter injection", () => {
    assert.equal(quotePostgrestValue("John, (Admin)"), '"John, (Admin)"');
    assert.equal(quotePostgrestValue('a"b\\c'), '"a\\"b\\\\c"');
    assert.equal(quotePostgrestValue("line1\r\nline2\0"), '"line1  line2 "');
  });

  it("escapes LIKE wildcards inside buildSafeIlikePattern", () => {
    assert.equal(buildSafeIlikePattern("  100%_test "), String.raw`"%100\\%\\_test%"`);
    assert.equal(buildSafeIlikePattern("foo\\bar,baz"), '"%foobar,baz%"');
  });

  it("paginates multi-page datasets beyond pageSize and terminates on partial page", async () => {
    const dataset = Array.from({ length: 7 }, (_, i) => ({ id: i + 1 }));
    const calls: Array<{ from: number; to: number }> = [];

    const all = await fetchAllRows<{ id: number }>(
      async (from, to) => {
        calls.push({ from, to });
        return { data: dataset.slice(from, to + 1), error: null };
      },
      3,
      20,
    );

    assert.equal(all.length, 7);
    assert.deepEqual(
      all.map((r) => r.id),
      [1, 2, 3, 4, 5, 6, 7],
    );
    assert.deepEqual(calls, [
      { from: 0, to: 2 },
      { from: 3, to: 5 },
      { from: 6, to: 8 },
    ]);
  });

  it("stops cleanly when exact multiple finishes on empty page", async () => {
    const dataset = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    let pageCalls = 0;

    const all = await fetchAllRows<{ id: number }>(
      async (from, to) => {
        pageCalls++;
        return { data: dataset.slice(from, to + 1), error: null };
      },
      2,
      10,
    );

    assert.equal(all.length, 4);
    assert.equal(pageCalls, 3);
  });

  it("throws when Supabase returns an error", async () => {
    await assert.rejects(
      () =>
        fetchAllRows(async () => ({
          data: null,
          error: new Error("PostgREST timeout"),
        })),
      /PostgREST timeout/,
    );
  });
});
