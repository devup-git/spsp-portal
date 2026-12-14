import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CreateMembershipApplicationSchema,
  EditMembershipApplicationByTokenSchema,
  ApproveAndInviteDatesSchema,
  ConfirmDateSelectionSchema,
  MEMBERSHIP_APPLICATION_CATEGORIES,
  MEMBERSHIP_APPLICATION_FEES,
  MEMBERSHIP_APPLICATION_STATUSES,
  parseAndValidatePaymentEvidence,
} from "../lib/membershipApplications";

function makeDataUrl(mime: string, bytes: number[]): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

describe("membershipApplications schema, fees & payment evidence validation", () => {
  it("enforces exact public tier categories and official Naira fee schedule", () => {
    assert.deepEqual(MEMBERSHIP_APPLICATION_CATEGORIES, [
      "Student Member",
      "Associate Member",
      "Full Member",
    ]);
    assert.equal(MEMBERSHIP_APPLICATION_FEES["Student Member"], 15000);
    assert.equal(MEMBERSHIP_APPLICATION_FEES["Associate Member"], 50000);
    assert.equal(MEMBERSHIP_APPLICATION_FEES["Full Member"], 70000);
  });

  it("accepts Student Member, Associate Member, and Full Member and rejects Fellow/Honorary Fellow", () => {
    const validEvidence = makeDataUrl("image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    for (const category of MEMBERSHIP_APPLICATION_CATEGORIES) {
      const result = CreateMembershipApplicationSchema.safeParse({
        fullName: "Adaeze Okafor",
        email: "adaeze@example.com",
        phone: "08031234567",
        membershipCategory: category,
        paymentEvidenceDataUrl: validEvidence,
      });
      assert.equal(result.success, true, `Expected ${category} to validate`);
    }

    for (const restrictedCategory of ["Fellow", "Honorary Fellow", "Institutional Member"]) {
      const result = CreateMembershipApplicationSchema.safeParse({
        fullName: "Adaeze Okafor",
        email: "adaeze@example.com",
        phone: "08031234567",
        membershipCategory: restrictedCategory,
        paymentEvidenceDataUrl: validEvidence,
      });
      assert.equal(result.success, false, `Expected ${restrictedCategory} to be rejected`);
    }
  });

  it("accepts authentic JPG, PNG, WebP, and PDF magic bytes", () => {
    const jpg = parseAndValidatePaymentEvidence(makeDataUrl("image/jpeg", [0xff, 0xd8, 0xff, 0xe0, 0x00]));
    assert.equal(jpg.mime, "image/jpeg");
    assert.equal(jpg.ext, "jpg");

    const png = parseAndValidatePaymentEvidence(makeDataUrl("image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    assert.equal(png.mime, "image/png");
    assert.equal(png.ext, "png");

    const webp = parseAndValidatePaymentEvidence(
      makeDataUrl("image/webp", [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
    );
    assert.equal(webp.mime, "image/webp");
    assert.equal(webp.ext, "webp");

    const pdf = parseAndValidatePaymentEvidence(makeDataUrl("application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]));
    assert.equal(pdf.mime, "application/pdf");
    assert.equal(pdf.ext, "pdf");
  });

  it("rejects unsupported MIME types, empty uploads, and spoofed magic bytes", () => {
    assert.throws(
      () => parseAndValidatePaymentEvidence("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
      /valid JPG, PNG, WebP, or PDF/i,
    );

    assert.throws(
      () => parseAndValidatePaymentEvidence("data:image/png;base64,"),
      /valid JPG, PNG, WebP, or PDF/i,
    );

    assert.throws(
      () => parseAndValidatePaymentEvidence(makeDataUrl("image/png", [0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74])),
      /do not match/i,
    );
  });

  it("supports edit-only schema, approved date-option statuses, and admin approval/date confirmation validation", () => {
    assert.ok(MEMBERSHIP_APPLICATION_STATUSES.includes("approved"));
    assert.ok(MEMBERSHIP_APPLICATION_STATUSES.includes("date_confirmed"));

    // Edit-mode allows partial updates without re-uploading payment evidence
    const validEdit = EditMembershipApplicationByTokenSchema.safeParse({
      fullName: "Adaeze Okafor Updated",
      phone: "08031234568",
      membershipCategory: "Full Member",
    });
    assert.equal(validEdit.success, true);

    // Admin approval with selectable date options requires UUIDs + non-empty date options
    const sampleId = "550e8400-e29b-41d4-a716-446655440000";
    const validApproval = ApproveAndInviteDatesSchema.safeParse({
      ids: [sampleId],
      dateOptions: ["Saturday, June 20, 2026 — 10:00 AM", "Saturday, July 4, 2026 — 10:00 AM"],
      customMessage: "Confirm your preferred cohort date.",
    });
    assert.equal(validApproval.success, true);

    const missingOptions = ApproveAndInviteDatesSchema.safeParse({
      ids: [sampleId],
      dateOptions: [],
    });
    assert.equal(missingOptions.success, false);

    // Date confirmation requires a valid chosen date string
    assert.equal(
      ConfirmDateSelectionSchema.safeParse({ selectedDate: "Saturday, June 20, 2026 — 10:00 AM" }).success,
      true,
    );
    assert.equal(ConfirmDateSelectionSchema.safeParse({ selectedDate: "" }).success, false);
  });
});
