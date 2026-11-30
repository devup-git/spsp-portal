import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter, bulkEmailRateLimiter } from "../middlewares/rateLimit";
import { runWithConcurrency } from "../lib/asyncBatch";
import { createInducteeSubmission } from "../lib/dataStore";
import {
  CreateMembershipApplicationSchema,
  UpdateMembershipApplicationSchema,
  NotifyTrainingSchema,
  MEMBERSHIP_APPLICATION_FEES,
  parseAndValidatePaymentEvidence,
  uploadPaymentEvidence,
  createMembershipApplication,
  listMembershipApplications,
  getMembershipApplicationById,
  updateMembershipApplication,
  deleteMembershipApplication,
} from "../lib/membershipApplications";
import {
  sendMembershipApplicationConfirmationEmail,
  sendTrainingAndInductionNotificationEmail,
} from "../lib/email";

const router: IRouter = Router();

// ── POST /membership-applications — Public Prospective Member Intake ──────────
router.post("/membership-applications", publicFormRateLimiter, async (req, res): Promise<void> => {
  const parsedBody = CreateMembershipApplicationSchema.safeParse(req.body);
  if (!parsedBody.success) {
    const firstIssue = parsedBody.error.issues[0]?.message || "Invalid membership application details";
    res.status(400).json({ error: firstIssue });
    return;
  }

  const input = parsedBody.data;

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

    let emailSent = false;
    try {
      emailSent = await sendMembershipApplicationConfirmationEmail({
        applicationId: application.id,
        fullName: application.fullName,
        email: application.email,
        membershipCategory: application.membershipCategory,
        amountPaid: application.amountPaid ?? canonicalFee,
        paymentReference: application.paymentReference,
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
      message: emailSent
        ? `Application submitted! A confirmation email acknowledging your interest has been sent to ${application.email}.`
        : "Application submitted and payment evidence stored. Confirmation email could not be confirmed automatically, but the Secretariat has received your application.",
      application,
    });
  } catch (err: any) {
    logger.error({ err }, "Failed to save membership application");
    // Clean up orphaned upload if DB insert failed
    await supabase.storage.from("certificates").remove([storagePath]).catch(() => {});
    res.status(500).json({ error: err.message || "Failed to submit membership application" });
  }
});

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
