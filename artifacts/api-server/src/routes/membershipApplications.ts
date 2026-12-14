import { Router, type IRouter } from "express";
import { randomUUID } from "crypto";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter, bulkEmailRateLimiter } from "../middlewares/rateLimit";
import { runWithConcurrency } from "../lib/asyncBatch";
import { createInducteeSubmission } from "../lib/dataStore";
import {
  CreateMembershipApplicationSchema,
  EditMembershipApplicationByTokenSchema,
  UpdateMembershipApplicationSchema,
  NotifyTrainingSchema,
  ApproveAndInviteDatesSchema,
  ConfirmDateSelectionSchema,
  MEMBERSHIP_APPLICATION_FEES,
  parseAndValidatePaymentEvidence,
  uploadPaymentEvidence,
  createMembershipApplication,
  listMembershipApplications,
  getMembershipApplicationById,
  getMembershipApplicationByEditToken,
  getMembershipApplicationByDateToken,
  findActiveMembershipApplicationByEmail,
  updateMembershipApplication,
  deleteMembershipApplication,
  type MembershipApplication,
} from "../lib/membershipApplications";
import {
  getAppBaseUrl,
  sendMembershipApplicationConfirmationEmail,
  sendTrainingAndInductionNotificationEmail,
  sendApplicationApprovedDateOptionsEmail,
  sendDateSelectionConfirmedEmail,
  sendSubmissionEditLinkEmail,
} from "../lib/email";

const router: IRouter = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toPublicApplicationEditView(app: MembershipApplication) {
  return {
    id: app.id,
    fullName: app.fullName,
    email: app.email,
    phone: app.phone,
    membershipCategory: app.membershipCategory,
    organization: app.organization,
    qualificationSummary: app.qualificationSummary,
    city: app.city,
    state: app.state,
    paymentReference: app.paymentReference,
    paymentDate: app.paymentDate,
    amountPaid: app.amountPaid,
    paymentEvidencePath: app.paymentEvidencePath,
    status: app.status,
    approvedAt: app.approvedAt,
    availableDateOptions: app.availableDateOptions || [],
    confirmedDate: app.confirmedDate,
    dateConfirmedAt: app.dateConfirmedAt,
    dateConfirmationToken: app.dateConfirmationToken,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

// ── POST /membership-applications — Public Prospective Member Intake ──────────
router.post("/membership-applications", publicFormRateLimiter, async (req, res): Promise<void> => {
  const parsedBody = CreateMembershipApplicationSchema.safeParse(req.body);
  if (!parsedBody.success) {
    const firstIssue = parsedBody.error.issues[0]?.message || "Invalid membership application details";
    res.status(400).json({ error: firstIssue });
    return;
  }

  const input = parsedBody.data;

  // Enforce single-submission rule: block duplicate active application for the same email
  try {
    const existingByEmail = await findActiveMembershipApplicationByEmail(input.email);
    if (existingByEmail) {
      res.status(409).json({
        error:
          "An application with this email address has already been submitted. Duplicate submissions are not allowed—please edit your existing application instead.",
        code: "DUPLICATE_SUBMISSION",
        canResendEditLink: true,
      });
      return;
    }
  } catch (dupErr: any) {
    logger.warn({ dupErr }, "Could not pre-check duplicate membership application");
  }

  let parsedEvidence: ReturnType<typeof parseAndValidatePaymentEvidence>;
  try {
    parsedEvidence = parseAndValidatePaymentEvidence(input.paymentEvidenceDataUrl);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Invalid payment evidence upload" });
    return;
  }

  let storagePath: string;
  try {
    storagePath = await uploadPaymentEvidence(input.fullName, parsedEvidence);
  } catch (err: any) {
    logger.error({ err }, "Could not store membership payment evidence");
    res.status(503).json({
      error: "Unable to upload your payment evidence right now. Please try again shortly.",
    });
    return;
  }

  try {
    const canonicalFee = MEMBERSHIP_APPLICATION_FEES[input.membershipCategory];
    let application = await createMembershipApplication({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      membershipCategory: input.membershipCategory,
      organization: input.organization,
      qualificationSummary: input.qualificationSummary,
      city: input.city,
      state: input.state,
      paymentReference: input.paymentReference,
      paymentDate: input.paymentDate,
      amountPaid: input.amountPaid ?? canonicalFee,
      paymentEvidencePath: storagePath,
    });

    const baseUrl = getAppBaseUrl();
    const editUrl = application.editToken ? `${baseUrl}/join?edit=${application.editToken}` : null;

    let emailSent = false;
    try {
      emailSent = await sendMembershipApplicationConfirmationEmail({
        applicationId: application.id,
        fullName: application.fullName,
        email: application.email,
        membershipCategory: application.membershipCategory,
        amountPaid: application.amountPaid ?? canonicalFee,
        paymentReference: application.paymentReference,
        editUrl,
      });

      if (emailSent) {
        const updated = await updateMembershipApplication(application.id, {
          confirmationEmailSent: true,
          confirmationEmailSentAt: new Date().toISOString(),
        });
        if (updated) application = updated;
      }
    } catch (emailErr) {
      logger.error({ emailErr, id: application.id }, "Confirmation email failed after persisting application");
    }

    res.status(201).json({
      success: true,
      emailSent,
      editToken: application.editToken,
      editUrl,
      message: emailSent
        ? `Application submitted! A confirmation email acknowledging your interest has been sent to ${application.email}.`
        : "Application submitted and payment evidence stored. Confirmation email could not be confirmed automatically, but the Secretariat has received your application.",
      application: toPublicApplicationEditView(application),
    });
  } catch (err: any) {
    logger.error({ err }, "Failed to save membership application");
    // Clean up orphaned upload if DB insert failed
    await supabase.storage.from("certificates").remove([storagePath]).catch(() => {});
    const isUniqueConflict =
      err?.code === "23505" || String(err?.message || "").toLowerCase().includes("duplicate");
    if (isUniqueConflict) {
      res.status(409).json({
        error:
          "An application with this email address already exists. Duplicate submissions are not permitted—please edit your existing submission.",
        code: "DUPLICATE_SUBMISSION",
        canResendEditLink: true,
      });
      return;
    }
    res.status(500).json({ error: err.message || "Failed to submit membership application" });
  }
});

// ── GET /membership-applications/by-token/:token — Load Own Application for Edit Mode ─
router.get("/membership-applications/by-token/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getMembershipApplicationByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Application submission not found for this edit link" });
      return;
    }
    res.json({ application: toPublicApplicationEditView(existing) });
  } catch (err: any) {
    logger.error({ err }, "Error loading application by edit token");
    res.status(500).json({ error: err.message || "Failed to load application" });
  }
});

// ── PATCH /membership-applications/by-token/:token — Edit Existing Application Only ─
router.patch("/membership-applications/by-token/:token", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getMembershipApplicationByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Application submission not found for this edit link" });
      return;
    }
    if (existing.status === "inducted") {
      res.status(409).json({ error: "This application has already been inducted and can no longer be edited." });
      return;
    }

    const parsedBody = EditMembershipApplicationByTokenSchema.safeParse(req.body);
    if (!parsedBody.success) {
      const firstIssue = parsedBody.error.issues[0]?.message || "Invalid update payload";
      res.status(400).json({ error: firstIssue });
      return;
    }
    const input = parsedBody.data;

    let nextEvidencePath = existing.paymentEvidencePath;
    if (input.paymentEvidenceDataUrl) {
      const parsedEvidence = parseAndValidatePaymentEvidence(input.paymentEvidenceDataUrl);
      nextEvidencePath = await uploadPaymentEvidence(
        input.fullName || existing.fullName,
        parsedEvidence,
      );
      if (existing.paymentEvidencePath && existing.paymentEvidencePath.startsWith("application-receipts/")) {
        await supabase.storage.from("certificates").remove([existing.paymentEvidencePath]).catch(() => {});
      }
    }

    const nextCategory = input.membershipCategory || existing.membershipCategory;
    const canonicalFee =
      MEMBERSHIP_APPLICATION_FEES[nextCategory as keyof typeof MEMBERSHIP_APPLICATION_FEES] ??
      existing.amountPaid;

    const updated = await updateMembershipApplication(existing.id, {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.membershipCategory !== undefined
        ? { membershipCategory: input.membershipCategory, amountPaid: input.amountPaid ?? canonicalFee }
        : input.amountPaid !== undefined
        ? { amountPaid: input.amountPaid }
        : {}),
      ...(input.organization !== undefined ? { organization: input.organization } : {}),
      ...(input.qualificationSummary !== undefined ? { qualificationSummary: input.qualificationSummary } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.state !== undefined ? { state: input.state } : {}),
      ...(input.paymentReference !== undefined ? { paymentReference: input.paymentReference } : {}),
      ...(input.paymentDate !== undefined ? { paymentDate: input.paymentDate } : {}),
      ...(nextEvidencePath !== existing.paymentEvidencePath ? { paymentEvidencePath: nextEvidencePath } : {}),
    });

    res.json({
      success: true,
      message: "Your existing membership application has been updated.",
      application: updated ? toPublicApplicationEditView(updated) : null,
    });
  } catch (err: any) {
    logger.error({ err }, "Error editing membership application by token");
    res.status(500).json({ error: err.message || "Failed to update application" });
  }
});

// ── POST /membership-applications/resend-edit-link — Send Private Edit Link by Email ─
router.post("/membership-applications/resend-edit-link", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const existing = await findActiveMembershipApplicationByEmail(email);
    if (existing) {
      let editToken = existing.editToken;
      if (!editToken) {
        editToken = randomUUID();
        await updateMembershipApplication(existing.id, { editToken });
      }
      const editUrl = `${getAppBaseUrl()}/join?edit=${editToken}`;
      await sendSubmissionEditLinkEmail({
        fullName: existing.fullName,
        email: existing.email,
        portalTitle: "Prospective Membership Registration",
        editUrl,
        referenceLabel: existing.id,
      }).catch((err) => logger.error({ err }, "Failed to email membership edit link"));
    }

    res.json({
      success: true,
      message:
        "If an active application exists for that email address, your private edit link has been sent to your inbox.",
    });
  } catch (err: any) {
    logger.error({ err }, "Error resending membership application edit link");
    res.status(500).json({ error: err.message || "Failed to process edit link request" });
  }
});

// ── GET /membership-applications/confirm-date/:token — Load Admin-Approved Date Options ─
router.get("/membership-applications/confirm-date/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid date confirmation token" });
      return;
    }

    const app = await getMembershipApplicationByDateToken(token);
    if (!app) {
      res.status(404).json({ error: "Date confirmation link is invalid or expired" });
      return;
    }

    res.json({
      application: {
        id: app.id,
        fullName: app.fullName,
        email: app.email,
        membershipCategory: app.membershipCategory,
        status: app.status,
        approvedAt: app.approvedAt,
        availableDateOptions: app.availableDateOptions || [],
        confirmedDate: app.confirmedDate,
        dateConfirmedAt: app.dateConfirmedAt,
      },
    });
  } catch (err: any) {
    logger.error({ err }, "Error loading date confirmation options");
    res.status(500).json({ error: err.message || "Failed to load date options" });
  }
});

async function handleConfirmDateSelection(req: any, res: any, isPatch: boolean): Promise<void> {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid date confirmation token" });
      return;
    }

    const parsed = ConfirmDateSelectionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Please choose a valid date option" });
      return;
    }

    const existing = await getMembershipApplicationByDateToken(token);
    if (!existing) {
      res.status(404).json({ error: "Date confirmation link not found" });
      return;
    }

    if (
      existing.status !== "approved" &&
      existing.status !== "date_confirmed" &&
      existing.status !== "training_scheduled" &&
      existing.status !== "inducted"
    ) {
      res.status(400).json({ error: "Your application has not been approved for date confirmation yet." });
      return;
    }

    const options = existing.availableDateOptions || [];
    const chosen = parsed.data.selectedDate.trim();
    if (!options.includes(chosen)) {
      res.status(400).json({ error: "Selected date must match one of the options approved by the Admin." });
      return;
    }

    if (!isPatch && existing.confirmedDate) {
      res.status(409).json({
        error: "You have already confirmed a date. Use Edit Mode to update your chosen date.",
        code: "DUPLICATE_SUBMISSION",
      });
      return;
    }

    const wasUpdated = Boolean(existing.confirmedDate);
    const updated = await updateMembershipApplication(existing.id, {
      confirmedDate: chosen,
      dateConfirmedAt: new Date().toISOString(),
      status:
        existing.status === "training_scheduled" || existing.status === "inducted"
          ? existing.status
          : "date_confirmed",
    });

    const editDateUrl = `${getAppBaseUrl()}/join/confirm/${token}`;
    await sendDateSelectionConfirmedEmail({
      applicationId: existing.id,
      fullName: existing.fullName,
      email: existing.email,
      membershipCategory: existing.membershipCategory,
      selectedDate: chosen,
      editDateUrl,
      isUpdated: wasUpdated,
    }).catch((err) => logger.error({ err }, "Failed sending date confirmation receipt"));

    res.json({
      success: true,
      isUpdated: wasUpdated,
      message: wasUpdated
        ? `Your selected date has been updated to ${chosen}.`
        : `Date confirmed (${chosen}). A confirmation email has been sent to ${existing.email}.`,
      application: updated
        ? {
            id: updated.id,
            fullName: updated.fullName,
            email: updated.email,
            membershipCategory: updated.membershipCategory,
            status: updated.status,
            approvedAt: updated.approvedAt,
            availableDateOptions: updated.availableDateOptions || [],
            confirmedDate: updated.confirmedDate,
            dateConfirmedAt: updated.dateConfirmedAt,
          }
        : null,
    });
  } catch (err: any) {
    logger.error({ err }, "Error confirming applicant date option");
    res.status(500).json({ error: err.message || "Failed to confirm date option" });
  }
}

router.post("/membership-applications/confirm-date/:token", publicFormRateLimiter, (req, res) =>
  handleConfirmDateSelection(req, res, false),
);

router.patch("/membership-applications/confirm-date/:token", publicFormRateLimiter, (req, res) =>
  handleConfirmDateSelection(req, res, true),
);

// ── GET /membership-applications — Admin Listing & Stats ──────────────────────
router.get("/membership-applications", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { status, category, batch, search } = req.query as Record<string, string>;
    const all = await listMembershipApplications();

    let filtered = all;
    if (status && status !== "all") {
      filtered = filtered.filter((a) => a.status === status);
    }
    if (category && category !== "all") {
      filtered = filtered.filter((a) => a.membershipCategory === category);
    }
    if (batch && batch !== "all") {
      filtered = filtered.filter((a) => a.trainingBatch === batch);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (a) =>
          a.fullName.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          (a.paymentReference && a.paymentReference.toLowerCase().includes(q)) ||
          (a.organization && a.organization.toLowerCase().includes(q)),
      );
    }

    res.json({
      applications: filtered,
      total: filtered.length,
        stats: {
        total: all.length,
        pending: all.filter((a) => a.status === "pending").length,
        paymentVerified: all.filter((a) => a.status === "payment_verified").length,
        approved: all.filter((a) => a.status === "approved").length,
        dateConfirmed: all.filter((a) => a.status === "date_confirmed").length,
        trainingScheduled: all.filter((a) => a.status === "training_scheduled").length,
        inducted: all.filter((a) => a.status === "inducted").length,
        declined: all.filter((a) => a.status === "declined").length,
      },
    });
  } catch (err: any) {
    logger.error({ err }, "Error listing membership applications");
    res.status(500).json({ error: err.message || "Failed to fetch membership applications" });
  }
});

// ── GET /membership-applications/:id/evidence — Admin Stream Payment Evidence ─
router.get("/membership-applications/:id/evidence", requireAdmin, async (req, res): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id || "");
    const appRecord = await getMembershipApplicationById(id);
    if (!appRecord) {
      res.status(404).json({ error: "Membership application not found" });
      return;
    }

    const storagePath = appRecord.paymentEvidencePath;
    if (!storagePath || storagePath.includes("..") || !storagePath.startsWith("application-receipts/")) {
      res.status(400).json({ error: "Invalid payment evidence path" });
      return;
    }

    const { data: blob, error } = await supabase.storage
      .from("certificates")
      .download(storagePath);

    if (error || !blob) {
      logger.error({ error, storagePath }, "Failed to download payment evidence from storage");
      res.status(404).json({ error: "Payment evidence file not found" });
      return;
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const lower = storagePath.toLowerCase();
    const contentType = lower.endsWith(".pdf")
      ? "application/pdf"
      : lower.endsWith(".png")
      ? "image/png"
      : lower.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename="${storagePath.split("/").pop() || "payment_evidence"}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err: any) {
    logger.error({ err }, "Error streaming payment evidence");
    res.status(500).json({ error: err.message || "Failed to load payment evidence" });
  }
});

// ── PATCH /membership-applications/:id — Admin Update Status / Notes ──────────
router.patch("/membership-applications/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id || "");
  const parsed = UpdateMembershipApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
    return;
  }

  try {
    const existing = await getMembershipApplicationById(id);
    if (!existing) {
      res.status(404).json({ error: "Membership application not found" });
      return;
    }

    const updated = await updateMembershipApplication(id, parsed.data);
    res.json({ success: true, application: updated });
  } catch (err: any) {
    logger.error({ err, id }, "Error updating membership application");
    res.status(500).json({ error: err.message || "Failed to update membership application" });
  }
});

// ── POST /membership-applications/approve-and-invite-dates — Admin Approve & Send Date Options ─
router.post(
  "/membership-applications/approve-and-invite-dates",
  requireAdmin,
  bulkEmailRateLimiter,
  async (req, res): Promise<void> => {
    const parsed = ApproveAndInviteDatesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid approval & date options payload" });
      return;
    }

    const uniqueDateOptions = Array.from(
      new Set(parsed.data.dateOptions.map((d) => d.trim()).filter(Boolean)),
    );
    if (uniqueDateOptions.length === 0) {
      res.status(400).json({ error: "Provide at least one selectable date option for the applicant." });
      return;
    }

    const { ids, customMessage } = parsed.data;

    try {
      const { data: rows, error } = await supabase
        .from("membership_applications")
        .select("*")
        .in("id", ids);

      if (error) throw error;
      if (!rows || rows.length === 0) {
        res.status(404).json({ error: "No matching applications found" });
        return;
      }

      const baseUrl = getAppBaseUrl();
      let sentCount = 0;
      let failedCount = 0;
      let approvedCount = 0;

      await runWithConcurrency(rows, 5, async (row) => {
        try {
          const token = row.date_confirmation_token || randomUUID();
          const confirmUrl = `${baseUrl}/join/confirm/${token}`;
          const existingConfirmed =
            typeof row.confirmed_date === "string" && uniqueDateOptions.includes(row.confirmed_date)
              ? row.confirmed_date
              : null;

          await updateMembershipApplication(row.id, {
            status: row.status === "inducted" ? "inducted" : existingConfirmed ? "date_confirmed" : "approved",
            approvedAt: row.approved_at || new Date().toISOString(),
            dateConfirmationToken: token,
            availableDateOptions: uniqueDateOptions,
            ...(row.confirmed_date && !existingConfirmed
              ? { confirmedDate: null, dateConfirmedAt: null }
              : {}),
          });
          approvedCount++;

          const sent = await sendApplicationApprovedDateOptionsEmail({
            applicationId: row.id,
            fullName: row.full_name,
            email: row.email,
            membershipCategory: row.membership_category,
            dateOptions: uniqueDateOptions,
            confirmUrl,
            customMessage: customMessage || null,
          });

          if (sent) {
            sentCount++;
          } else {
            failedCount++;
          }
        } catch (err) {
          logger.error({ err, id: row.id }, "Approve and invite dates failed for applicant");
          failedCount++;
        }
      });

      res.json({
        success: approvedCount > 0,
        approvedCount,
        sentCount,
        failedCount,
        total: rows.length,
        message: `Approved ${approvedCount} applicant(s) and sent date-selection emails to ${sentCount} of ${rows.length}.`,
      });
    } catch (err: any) {
      logger.error({ err }, "Error approving applications and sending date options");
      res.status(500).json({ error: err.message || "Failed to approve and invite dates" });
    }
  },
);

// ── POST /membership-applications/notify-training — Batch Training & Induction Emails ─
router.post(
  "/membership-applications/notify-training",
  requireAdmin,
  bulkEmailRateLimiter,
  async (req, res): Promise<void> => {
    const parsed = NotifyTrainingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid notification payload" });
      return;
    }

    const { ids, trainingBatch, trainingDate, trainingVenueOrLink, inductionDate, customMessage } = parsed.data;

    try {
      const { data: rows, error } = await supabase
        .from("membership_applications")
        .select("*")
        .in("id", ids);

      if (error) throw error;
      if (!rows || rows.length === 0) {
        res.status(404).json({ error: "No matching applications found" });
        return;
      }

      let sentCount = 0;
      let failedCount = 0;

      await runWithConcurrency(rows, 5, async (row) => {
        try {
          const sent = await sendTrainingAndInductionNotificationEmail({
            fullName: row.full_name,
            email: row.email,
            membershipCategory: row.membership_category,
            trainingBatch,
            trainingDate,
            trainingVenueOrLink,
            inductionDate: inductionDate || null,
            customMessage: customMessage || null,
          });

          if (sent) {
            await updateMembershipApplication(row.id, {
              trainingNotified: true,
              trainingNotifiedAt: new Date().toISOString(),
              trainingBatch,
              status: row.status === "inducted" ? "inducted" : "training_scheduled",
            });
            sentCount++;
          } else {
            failedCount++;
          }
        } catch (err) {
          logger.error({ err, id: row.id }, "Training notification failed for applicant");
          failedCount++;
        }
      });

      res.json({
        success: sentCount > 0,
        sentCount,
        failedCount,
        total: rows.length,
        message: `Training & induction notification sent to ${sentCount} of ${rows.length} applicant(s).`,
      });
    } catch (err: any) {
      logger.error({ err }, "Error dispatching training notifications");
      res.status(500).json({ error: err.message || "Failed to send training notifications" });
    }
  },
);

// ── POST /membership-applications/:id/promote-to-inductee — Move to Next Induction Batch ─
router.post("/membership-applications/:id/promote-to-inductee", requireAdmin, async (req, res): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id || "");
    const appRecord = await getMembershipApplicationById(id);
    if (!appRecord) {
      res.status(404).json({ error: "Membership application not found" });
      return;
    }

    if (appRecord.inducteeSubmissionId) {
      res.status(409).json({ error: "This applicant has already been promoted to the inductee queue." });
      return;
    }

    const cohort =
      (typeof req.body?.cohort === "string" && req.body.cohort.trim()) ||
      appRecord.trainingBatch ||
      "2026 National Induction";

    const inductee = await createInducteeSubmission({
      fullName: appRecord.fullName,
      email: appRecord.email,
      phone: appRecord.phone,
      membershipCategory: appRecord.membershipCategory,
      photoUrl: null,
      cohort,
      status: "pending",
      adminNotes: `Promoted from Membership Application (${appRecord.id}) after training/payment verification.`,
      certificateId: null,
      membershipNumber: null,
      wantsHardCopy: false,
      deliveryAddress: null,
      city: appRecord.city,
      state: appRecord.state,
      deliveryNotes: null,
    });

    const updatedApp = await updateMembershipApplication(id, {
      status: "inducted",
      inducteeSubmissionId: inductee.id,
      trainingBatch: cohort,
    });

    res.json({
      success: true,
      message: `${appRecord.fullName} added to the Inductee Approvals queue under "${cohort}".`,
      inductee,
      application: updatedApp,
    });
  } catch (err: any) {
    logger.error({ err }, "Error promoting application to inductee queue");
    res.status(500).json({ error: err.message || "Failed to promote applicant" });
  }
});

// ── DELETE /membership-applications/:id — Admin Delete Application ────────────
router.delete("/membership-applications/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id || "");
    const existing = await getMembershipApplicationById(id);
    if (!existing) {
      res.status(404).json({ error: "Membership application not found" });
      return;
    }

    if (existing.paymentEvidencePath && existing.paymentEvidencePath.startsWith("application-receipts/")) {
      await supabase.storage.from("certificates").remove([existing.paymentEvidencePath]).catch(() => {});
    }

    await deleteMembershipApplication(id);
    res.json({ success: true, message: "Membership application deleted successfully" });
  } catch (err: any) {
    logger.error({ err }, "Error deleting membership application");
    res.status(500).json({ error: err.message || "Failed to delete membership application" });
  }
});

export default router;
