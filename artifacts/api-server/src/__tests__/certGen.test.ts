import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeCohort,
  generateMembershipNumber,
  generateVerificationCode,
  stripTitle,
  transformGoogleDriveUrl,
} from "../lib/certGen";

describe("certGen pure utilities", () => {
  it("strips Nigerian academic, military, and honorific titles recursively", () => {
    assert.equal(stripTitle("Prof. John Tor Tsuwa"), "John Tor Tsuwa");
    assert.equal(stripTitle("Brig. Gen. (Dr.) Amina Bello"), "Amina Bello");
    assert.equal(stripTitle("Chief   Barr.  Emeka  Okafor"), "Emeka Okafor");
    assert.equal(stripTitle(""), "");
  });

  it("formats verification codes with uppercase prefix and 4-digit serial", () => {
    assert.equal(generateVerificationCode("Full Member", 2026, 7), "SPSP-FM-2026-0007");
    assert.equal(generateVerificationCode("Fellow", 2025, 125), "SPSP-F-2025-0125");
    assert.equal(generateVerificationCode("Unknown Category", 2026, 1), "SPSP-MB-2026-0001");
  });

  it("formats membership numbers with category code and 3-digit padded serial", () => {
    assert.equal(generateMembershipNumber("Associate Member", 2026, 9), "SPSP/AM/2026/009");
    assert.equal(generateMembershipNumber("Student Member", 2026, 1200), "SPSP/SM/2026/1200");
    assert.equal(generateMembershipNumber("Other", 2026, 4), "SPSP/MB/2026/004");
  });

  it("transforms Google Drive share links into direct thumbnail streams", () => {
    assert.equal(
      transformGoogleDriveUrl("https://drive.google.com/file/d/1AbCdEfG_123/view?usp=sharing"),
      "https://drive.google.com/thumbnail?id=1AbCdEfG_123&sz=w1000",
    );
    assert.equal(
      transformGoogleDriveUrl("https://drive.google.com/open?id=XYZ_987"),
      "https://drive.google.com/thumbnail?id=XYZ_987&sz=w1000",
    );
    assert.equal(
      transformGoogleDriveUrl("https://example.com/photo.jpg"),
      "https://example.com/photo.jpg",
    );
  });

  it("computes cohort month and year using UTC date semantics", () => {
    assert.equal(computeCohort("2026-09-15"), "September 2026 National Induction");
    assert.equal(computeCohort("2025-01-05T00:00:00Z"), "January 2025 National Induction");
    assert.match(computeCohort("not-a-date"), /^[A-Z][a-z]+ \d{4} National Induction$/);
  });
});
