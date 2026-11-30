import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyDuplicateFlags,
  cleanNameString,
  extractGridRows,
  findHeaderRowIndex,
  normalizeCategory,
  normalizeRow,
  parseDateValue,
  validateRecord,
} from "../lib/bulkCertParser";

describe("bulkCertParser Excel/CSV normalization & validation", () => {
  it("strips list numbering and bullets from member names", () => {
    assert.equal(cleanNameString("1. Dr. John Tsuwa"), "Dr. John Tsuwa");
    assert.equal(cleanNameString("04) Prof. Ngozi Ade"), "Prof. Ngozi Ade");
    assert.equal(cleanNameString("• Musa Abdullahi"), "Musa Abdullahi");
  });

  it("skips title banner rows when detecting table header row", () => {
    const grid = [
      ["SOCIETY FOR PEACE STUDIES AND PRACTICE"],
      ["2026 NATIONAL INDUCTION LIST"],
      ["S/N", "Full Name", "Membership Category", "Email"],
      ["1", "Chinedu Eze", "Full Member", "chinedu@example.com"],
    ];

    assert.equal(findHeaderRowIndex(grid), 2);
    const extracted = extractGridRows(grid);
    assert.equal(extracted.length, 1);
    assert.equal(extracted[0]["Full Name"], "Chinedu Eze");
  });

  it("parses ISO, DMY slash/dot, 4-digit years, Date objects, and Excel serials", () => {
    assert.equal(parseDateValue("2026-06-14T10:30:00Z"), "2026-06-14");
    assert.equal(parseDateValue("14/06/2026"), "2026-06-14");
    assert.equal(parseDateValue("9.3.2025"), "2025-03-09");
    assert.equal(parseDateValue("2019"), "2019-01-01");
    assert.equal(parseDateValue(new Date(2026, 2, 9)), "2026-03-09");
    assert.equal(parseDateValue(44123), "2020-10-19");
    assert.equal(parseDateValue("N/A"), undefined);
  });

  it("normalizes exact and fuzzy membership categories", () => {
    assert.equal(normalizeCategory("associate"), "Associate Member");
    assert.equal(normalizeCategory("Honorary Fellow"), "Honorary Fellow");
    assert.equal(normalizeCategory("Fellow of SPSP"), "Fellow");
    assert.equal(normalizeCategory("student"), "Student Member");
    assert.equal(normalizeCategory("full membership"), "Full Member");
  });

  it("assembles split name columns and prioritizes new membership numbers", () => {
    const normalized = normalizeRow({
      Title: "Dr.",
      Surname: "Bello",
      "First Name": "Sadiq",
      "Other Names": "K.",
      Cadre: "Associate",
      "Old Cert No": "SPSP/AM/2020/001",
      "New Membership Number (2026)": "SPSP/AM/2026/088",
      "Email Address": "sadiq@example.com",
      "Induction Date": "15/05/2026",
    });

    assert.equal(normalized.fullName, "Dr. Bello Sadiq K.");
    assert.equal(normalized.membershipCategory, "Associate");
    assert.equal(normalized.membershipNumber, "SPSP/AM/2026/088");
    assert.equal(normalized.issueDate, "2026-05-15");
  });

  it("validates records and flags duplicates by normalized name + category", () => {
    const r1 = validateRecord(
      {
        fullName: "1. Prof. Grace Danjuma",
        email: "grace@example.com",
        membershipCategory: "fellow",
      },
      "2026-07-01",
    );
    const r2 = validateRecord(
      {
        fullName: "Prof. Grace Danjuma",
        email: "grace2@example.com",
        membershipCategory: "Fellow",
      },
      "2026-07-01",
    );
    const invalid = validateRecord(
      {
        fullName: "Bad Row",
        email: "not-an-email",
        membershipCategory: "VIP",
      },
      "2026-07-01",
    );

    assert.equal(r1.isValid, true);
    assert.equal(r1.issueDate, "2026-07-01");
    assert.equal(invalid.isValid, false);
    assert.equal(invalid.errors.length, 2);

    const flagged = applyDuplicateFlags([r1, r2]);
    assert.equal(flagged[0].isDuplicateInFile, true);
    assert.equal(flagged[1].isDuplicateInFile, true);
    assert.equal(flagged[0].isValid, false);
  });
});
