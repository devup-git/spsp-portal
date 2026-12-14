import { z } from "@workspace/api-zod";
import { randomUUID } from "crypto";
import { supabase } from "./supabase";
import { logger } from "./logger";
import { fetchAllRows } from "./supabaseQuery";

export const MEMBERSHIP_APPLICATION_CATEGORIES = [
  "Student Member",
  "Associate Member",
  "Full Member",
] as const;

export type MembershipApplicationCategory = (typeof MEMBERSHIP_APPLICATION_CATEGORIES)[number];

export const MEMBERSHIP_APPLICATION_FEES: Record<MembershipApplicationCategory, number> = {
  "Student Member": 15000,
  "Associate Member": 50000,
  "Full Member": 70000,
};

export const MEMBERSHIP_APPLICATION_STATUSES = [
  "pending",
  "approved",
  "payment_verified",
  "date_confirmed",
  "training_scheduled",
  "inducted",
  "declined",
] as const;

export type MembershipApplicationStatus = (typeof MEMBERSHIP_APPLICATION_STATUSES)[number];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MembershipApplication {
  id: string;
  editToken: string;
  dateConfirmationToken: string | null;
  availableDateOptions: string[];
  confirmedDate: string | null;
  dateConfirmedAt: string | null;
  approvedAt: string | null;
  fullName: string;
  email: string;
  phone: string;
  membershipCategory: MembershipApplicationCategory;
  organization: string | null;
  qualificationSummary: string | null;
  city: string | null;
  state: string | null;
  paymentReference: string | null;
  paymentDate: string | null;
  amountPaid: number | null;
  paymentEvidencePath: string;
  confirmationEmailSent: boolean;
  confirmationEmailSentAt: string | null;
  trainingNotified: boolean;
  trainingNotifiedAt: string | null;
  trainingBatch: string | null;
  status: MembershipApplicationStatus;
  adminNotes: string | null;
  inducteeSubmissionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CreateMembershipApplicationSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("A valid email address is required"),
  phone: z.string().trim().min(6, "Phone / WhatsApp number is required"),
  membershipCategory: z.enum(MEMBERSHIP_APPLICATION_CATEGORIES),
  organization: z.string().trim().max(200).optional().nullable(),
  qualificationSummary: z.string().trim().max(2000).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  paymentDate: z.string().trim().max(40).optional().nullable(),
  amountPaid: z.coerce.number().int().positive().max(10000000).optional().nullable(),
  paymentEvidenceDataUrl: z
    .string()
    .min(20, "Evidence of payment file is required before submitting"),
});

export const UpdateMembershipApplicationSchema = z.object({
  status: z.enum(MEMBERSHIP_APPLICATION_STATUSES).optional(),
  adminNotes: z.string().trim().max(2000).optional().nullable(),
  trainingBatch: z.string().trim().max(160).optional().nullable(),
  availableDateOptions: z.array(z.string().trim().min(2).max(200)).optional(),
  confirmedDate: z.string().trim().max(200).optional().nullable(),
});

export const EditMembershipApplicationByTokenSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").optional(),
  phone: z.string().trim().min(6, "Phone / WhatsApp number is required").optional(),
  membershipCategory: z.enum(MEMBERSHIP_APPLICATION_CATEGORIES).optional(),
  organization: z.string().trim().max(200).optional().nullable(),
  qualificationSummary: z.string().trim().max(2000).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  paymentDate: z.string().trim().max(40).optional().nullable(),
  amountPaid: z.coerce.number().int().positive().max(10000000).optional().nullable(),
  paymentEvidenceDataUrl: z.string().min(20).optional(),
});

export const ApproveAndInviteDatesSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Select at least one applicant"),
  dateOptions: z
    .array(z.string().trim().min(2, "Date option cannot be empty").max(200))
    .min(1, "Provide at least one date option for the applicant(s) to confirm"),
  adminNotes: z.string().trim().max(2000).optional().nullable(),
  customMessage: z.string().trim().max(2000).optional().nullable(),
});

export const ConfirmDateSelectionSchema = z.object({
  selectedDate: z.string().trim().min(2, "Please select a valid date option").max(200),
});

export const NotifyTrainingSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Select at least one applicant"),
  trainingBatch: z.string().trim().min(2, "Training batch label is required"),
  trainingDate: z.string().trim().min(2, "Training date/schedule is required"),
  trainingVenueOrLink: z.string().trim().min(2, "Training venue or meeting link is required"),
  inductionDate: z.string().trim().max(120).optional().nullable(),
  customMessage: z.string().trim().max(2000).optional().nullable(),
});

const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ParsedPaymentEvidence {
  mime: string;
  ext: string;
  buffer: Buffer;
}

function matchesMagicBytes(mime: string, buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (mime === "application/pdf") {
    return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46; // %PDF
  }
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

/**
 * Parses and validates a base64 data URL for uploaded payment evidence (JPG, PNG, WebP, PDF).
 */
export function parseAndValidatePaymentEvidence(dataUrl: string): ParsedPaymentEvidence {
  const match = String(dataUrl || "").match(/^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error("Payment evidence must be a valid JPG, PNG, WebP, or PDF upload.");
  }

  const rawMime = match[1].toLowerCase();
  const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const base64Body = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(base64Body, "base64");

  if (buffer.length === 0) {
    throw new Error("Uploaded payment evidence file is empty.");
  }
  if (buffer.length > MAX_EVIDENCE_BYTES) {
    throw new Error("Payment evidence file exceeds the 10 MB size limit.");
  }
  if (!matchesMagicBytes(mime, buffer)) {
    throw new Error("Uploaded file contents do not match the declared image or PDF format.");
  }

  const ext =
    mime === "application/pdf"
      ? "pdf"
      : mime === "image/png"
      ? "png"
      : mime === "image/webp"
      ? "webp"
      : "jpg";

  return { mime, ext, buffer };
}

export async function uploadPaymentEvidence(
  fullName: string,
  parsed: ParsedPaymentEvidence,
): Promise<string> {
  const safeName = fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "applicant";
  const storagePath = `application-receipts/${safeName}_${Date.now()}_${randomUUID().slice(0, 8)}.${parsed.ext}`;

  const { error } = await supabase.storage
    .from("certificates")
    .upload(storagePath, parsed.buffer, {
      contentType: parsed.mime,
      upsert: false,
    });

  if (error) {
    logger.error({ error, storagePath }, "Failed to upload membership application payment evidence");
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  return storagePath;
}

export function rowToMembershipApplication(row: any): MembershipApplication {
  const rawOptions = Array.isArray(row.available_date_options) ? row.available_date_options : [];
  return {
    id: row.id,
    editToken: row.edit_token ?? "",
    dateConfirmationToken: row.date_confirmation_token ?? null,
    availableDateOptions: rawOptions.filter((opt: any) => typeof opt === "string" && opt.trim().length > 0),
    confirmedDate: row.confirmed_date ?? null,
    dateConfirmedAt: row.date_confirmed_at ?? null,
    approvedAt: row.approved_at ?? null,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    membershipCategory: row.membership_category,
    organization: row.organization ?? null,
    qualificationSummary: row.qualification_summary ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    paymentReference: row.payment_reference ?? null,
    paymentDate: row.payment_date ?? null,
    amountPaid: row.amount_paid ?? null,
    paymentEvidencePath: row.payment_evidence_path,
    confirmationEmailSent: Boolean(row.confirmation_email_sent),
    confirmationEmailSentAt: row.confirmation_email_sent_at ?? null,
    trainingNotified: Boolean(row.training_notified),
    trainingNotifiedAt: row.training_notified_at ?? null,
    trainingBatch: row.training_batch ?? null,
    status: row.status ?? "pending",
    adminNotes: row.admin_notes ?? null,
    inducteeSubmissionId: row.inductee_submission_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function findActiveMembershipApplicationByEmail(
  email: string,
): Promise<MembershipApplication | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;

  const { data, error } = await supabase
    .from("membership_applications")
    .select("*")
    .ilike("email", cleanEmail)
    .neq("status", "declined")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return rowToMembershipApplication(data);
}

export async function getMembershipApplicationByEditToken(
  token: string,
): Promise<MembershipApplication | null> {
  if (!UUID_REGEX.test(token)) return null;
  const { data, error } = await supabase
    .from("membership_applications")
    .select("*")
    .eq("edit_token", token)
    .maybeSingle();

  if (error || !data) return null;
  return rowToMembershipApplication(data);
}

export async function getMembershipApplicationByDateToken(
  token: string,
): Promise<MembershipApplication | null> {
  if (!UUID_REGEX.test(token)) return null;
  const { data, error } = await supabase
    .from("membership_applications")
    .select("*")
    .eq("date_confirmation_token", token)
    .maybeSingle();

  if (error || !data) return null;
  return rowToMembershipApplication(data);
}

export async function createMembershipApplication(input: {
  fullName: string;
  email: string;
  phone: string;
  membershipCategory: MembershipApplicationCategory;
  organization?: string | null;
  qualificationSummary?: string | null;
  city?: string | null;
  state?: string | null;
  paymentReference?: string | null;
  paymentDate?: string | null;
  amountPaid?: number | null;
  paymentEvidencePath: string;
}): Promise<MembershipApplication> {
  const nowIso = new Date().toISOString();
  const canonicalFee = MEMBERSHIP_APPLICATION_FEES[input.membershipCategory];

  const { data, error } = await supabase
    .from("membership_applications")
    .insert({
      edit_token: randomUUID(),
      full_name: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      membership_category: input.membershipCategory,
      organization: input.organization?.trim() || null,
      qualification_summary: input.qualificationSummary?.trim() || null,
      city: input.city?.trim() || null,
      state: input.state?.trim() || null,
      payment_reference: input.paymentReference?.trim() || null,
      payment_date: input.paymentDate?.trim() || null,
      amount_paid: input.amountPaid ?? canonicalFee,
      payment_evidence_path: input.paymentEvidencePath,
      available_date_options: [],
      confirmation_email_sent: false,
      training_notified: false,
      status: "pending",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select()
    .single();

  if (error || !data) {
    logger.error({ error }, "Failed to insert membership application");
    throw new Error(`Failed to save membership application: ${error?.message || "Unknown error"}`);
  }

  return rowToMembershipApplication(data);
}

export async function listMembershipApplications(): Promise<MembershipApplication[]> {
  const rows = await fetchAllRows((from, to) =>
    supabase
      .from("membership_applications")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, to),
  );
  return rows.map(rowToMembershipApplication);
}

export async function getMembershipApplicationById(id: string): Promise<MembershipApplication | null> {
  const { data, error } = await supabase
    .from("membership_applications")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return rowToMembershipApplication(data);
}

export async function updateMembershipApplication(
  id: string,
  updates: Partial<{
    fullName: string;
    phone: string;
    membershipCategory: MembershipApplicationCategory;
    organization: string | null;
    qualificationSummary: string | null;
    city: string | null;
    state: string | null;
    paymentReference: string | null;
    paymentDate: string | null;
    amountPaid: number | null;
    paymentEvidencePath: string;
    status: MembershipApplicationStatus;
    adminNotes: string | null;
    trainingBatch: string | null;
    confirmationEmailSent: boolean;
    confirmationEmailSentAt: string | null;
    trainingNotified: boolean;
    trainingNotifiedAt: string | null;
    inducteeSubmissionId: string | null;
    editToken: string;
    dateConfirmationToken: string | null;
    availableDateOptions: string[];
    confirmedDate: string | null;
    dateConfirmedAt: string | null;
    approvedAt: string | null;
  }>,
): Promise<MembershipApplication | null> {
  const row: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.fullName !== undefined) row.full_name = updates.fullName;
  if (updates.phone !== undefined) row.phone = updates.phone;
  if (updates.membershipCategory !== undefined) row.membership_category = updates.membershipCategory;
  if (updates.organization !== undefined) row.organization = updates.organization;
  if (updates.qualificationSummary !== undefined) row.qualification_summary = updates.qualificationSummary;
  if (updates.city !== undefined) row.city = updates.city;
  if (updates.state !== undefined) row.state = updates.state;
  if (updates.paymentReference !== undefined) row.payment_reference = updates.paymentReference;
  if (updates.paymentDate !== undefined) row.payment_date = updates.paymentDate;
  if (updates.amountPaid !== undefined) row.amount_paid = updates.amountPaid;
  if (updates.paymentEvidencePath !== undefined) row.payment_evidence_path = updates.paymentEvidencePath;
  if (updates.status !== undefined) row.status = updates.status;
  if (updates.adminNotes !== undefined) row.admin_notes = updates.adminNotes;
  if (updates.trainingBatch !== undefined) row.training_batch = updates.trainingBatch;
  if (updates.confirmationEmailSent !== undefined) row.confirmation_email_sent = updates.confirmationEmailSent;
  if (updates.confirmationEmailSentAt !== undefined) row.confirmation_email_sent_at = updates.confirmationEmailSentAt;
  if (updates.trainingNotified !== undefined) row.training_notified = updates.trainingNotified;
  if (updates.trainingNotifiedAt !== undefined) row.training_notified_at = updates.trainingNotifiedAt;
  if (updates.inducteeSubmissionId !== undefined) row.inductee_submission_id = updates.inducteeSubmissionId;
  if (updates.editToken !== undefined) row.edit_token = updates.editToken;
  if (updates.dateConfirmationToken !== undefined) row.date_confirmation_token = updates.dateConfirmationToken;
  if (updates.availableDateOptions !== undefined) row.available_date_options = updates.availableDateOptions;
  if (updates.confirmedDate !== undefined) row.confirmed_date = updates.confirmedDate;
  if (updates.dateConfirmedAt !== undefined) row.date_confirmed_at = updates.dateConfirmedAt;
  if (updates.approvedAt !== undefined) row.approved_at = updates.approvedAt;

  const { data, error } = await supabase
    .from("membership_applications")
    .update(row)
    .eq("id", id)
    .select()
    .maybeSingle();

  if (error) {
    logger.error({ error, id }, "Failed to update membership application");
    throw new Error(`Failed to update membership application: ${error.message}`);
  }

  return data ? rowToMembershipApplication(data) : null;
}

export async function deleteMembershipApplication(id: string): Promise<boolean> {
  const { error } = await supabase
    .from("membership_applications")
    .delete()
    .eq("id", id);

  if (error) {
    logger.error({ error, id }, "Failed to delete membership application");
    throw new Error(`Failed to delete membership application: ${error.message}`);
  }

  return true;
}
