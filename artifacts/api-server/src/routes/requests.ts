import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import { fetchAllRows } from "../lib/supabaseQuery";
import { getAppBaseUrl, sendSubmissionEditLinkEmail } from "../lib/email";
import { randomUUID } from "crypto";

const router: IRouter = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toPublicRequestView(row: any) {
  return {
    id: row.id,
    requestType: row.request_type,
    certificateType: row.certificate_type,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    membershipNumber: row.membership_number ?? null,
    membershipCategory: row.membership_category ?? null,
    conferenceCode: row.conference_code ?? null,
    paperTitle: row.paper_title ?? null,
    institution: row.institution ?? null,
    yearInductedOrAttended: row.year_inducted_or_attended ?? null,
    correctionDetails: row.correction_details,
    evidenceUrl: row.evidence_url ?? null,
    status: row.status,
    editToken: row.edit_token,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// ── POST /requests — Public submission for recertification, missing certificates, corrections ─
router.post("/requests", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const {
      requestType,
      certificateType,
      fullName,
      email,
      phone,
      membershipNumber,
      membershipCategory,
      conferenceCode,
      paperTitle,
      institution,
      yearInductedOrAttended,
      correctionDetails,
      evidenceUrl,
    } = req.body;

    if (!fullName || !fullName.trim()) {
      res.status(400).json({ error: "Full Name is required." });
      return;
    }

    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "A valid email address is required." });
      return;
    }

    if (!correctionDetails || !correctionDetails.trim()) {
      res.status(400).json({ error: "Please provide details about your request or required correction." });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const resolvedRequestType = requestType || "correction";
    const resolvedCertificateType = certificateType || "membership";

    // Block duplicate open request for same email + requestType + certificateType
    const { data: existingRows } = await supabase
      .from("certificate_requests")
      .select("id, edit_token")
      .eq("email", normalizedEmail)
      .eq("request_type", resolvedRequestType)
      .eq("certificate_type", resolvedCertificateType)
      .in("status", ["pending", "in_review"])
      .limit(1);

    if (existingRows && existingRows.length > 0) {
      res.status(409).json({
        error:
          "You already have an active request of this type under review. Duplicate submissions are not permitted—please edit your existing request instead.",
        code: "DUPLICATE_SUBMISSION",
        canResendEditLink: true,
      });
      return;
    }

    const editToken = randomUUID();
    const payload = {
      id: randomUUID(),
      edit_token: editToken,
      request_type: resolvedRequestType,
      certificate_type: resolvedCertificateType,
      full_name: fullName.trim(),
      email: normalizedEmail,
      phone: phone ? phone.trim() : null,
      membership_number: membershipNumber ? membershipNumber.trim() : null,
      membership_category: membershipCategory ? membershipCategory.trim() : null,
      conference_code: conferenceCode ? conferenceCode.trim() : null,
      paper_title: paperTitle ? paperTitle.trim() : null,
      institution: institution ? institution.trim() : null,
      year_inducted_or_attended: yearInductedOrAttended ? yearInductedOrAttended.trim() : null,
      correction_details: correctionDetails.trim(),
      evidence_url: evidenceUrl ? evidenceUrl.trim() : null,
      status: "pending",
      admin_notes: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: dbData, error: dbError } = await supabase
      .from("certificate_requests")
      .insert(payload)
      .select()
      .single();

    if (dbError) {
      logger.error({ dbError }, "Supabase certificate_requests insert failed");
      res.status(503).json({
        error: "Unable to persist your request right now. Please try again shortly or contact info@spsp.org.ng.",
      });
      return;
    }

    const persisted = dbData || payload;
    res.status(201).json({
      success: true,
      message: "Your request has been received by the SPSP Secretariat. You will be notified once reviewed.",
      requestId: persisted.id,
      editToken: persisted.edit_token || editToken,
      request: toPublicRequestView(persisted),
    });
  } catch (err: any) {
    logger.error({ err }, "Error processing certificate request");
    res.status(500).json({ error: err.message || "Failed to submit request" });
  }
});

// ── GET /requests/submission/:token — Load Own Request for Edit Mode ───────────
router.get("/requests/submission/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const { data, error } = await supabase
      .from("certificate_requests")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: "Request submission not found for this edit link" });
      return;
    }
    res.json({ request: toPublicRequestView(data) });
  } catch (err: any) {
    logger.error({ err }, "Error loading certificate request by edit token");
    res.status(500).json({ error: err.message || "Failed to load request" });
  }
});

// ── PATCH /requests/submission/:token — Edit Existing Request Only ────────────
router.patch("/requests/submission/:token", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const { data: existing, error: fetchErr } = await supabase
      .from("certificate_requests")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      res.status(404).json({ error: "Request submission not found for this edit link" });
      return;
    }
    if (existing.status === "resolved" || existing.status === "rejected") {
      res.status(409).json({ error: `This request has already been marked ${existing.status} and can no longer be edited.` });
      return;
    }

    const {
      requestType,
      certificateType,
      fullName,
      email,
      phone,
      membershipNumber,
      membershipCategory,
      conferenceCode,
      paperTitle,
      institution,
      yearInductedOrAttended,
      correctionDetails,
      evidenceUrl,
    } = req.body;

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (requestType) updatePayload.request_type = requestType;
    if (certificateType) updatePayload.certificate_type = certificateType;
    if (typeof fullName === "string" && fullName.trim()) updatePayload.full_name = fullName.trim();
    if (typeof email === "string" && email.includes("@")) updatePayload.email = email.trim().toLowerCase();
    if (phone !== undefined) updatePayload.phone = phone ? String(phone).trim() : null;
    if (membershipNumber !== undefined) updatePayload.membership_number = membershipNumber ? String(membershipNumber).trim() : null;
    if (membershipCategory !== undefined) updatePayload.membership_category = membershipCategory ? String(membershipCategory).trim() : null;
    if (conferenceCode !== undefined) updatePayload.conference_code = conferenceCode ? String(conferenceCode).trim() : null;
    if (paperTitle !== undefined) updatePayload.paper_title = paperTitle ? String(paperTitle).trim() : null;
    if (institution !== undefined) updatePayload.institution = institution ? String(institution).trim() : null;
    if (yearInductedOrAttended !== undefined) updatePayload.year_inducted_or_attended = yearInductedOrAttended ? String(yearInductedOrAttended).trim() : null;
    if (typeof correctionDetails === "string" && correctionDetails.trim()) updatePayload.correction_details = correctionDetails.trim();
    if (evidenceUrl !== undefined) updatePayload.evidence_url = evidenceUrl ? String(evidenceUrl).trim() : null;

    const { data: updated, error: updErr } = await supabase
      .from("certificate_requests")
      .update(updatePayload)
      .eq("id", existing.id)
      .select()
      .single();

    if (updErr) throw updErr;

    res.json({
      success: true,
      message: "Your existing certificate support/correction request has been updated.",
      request: toPublicRequestView(updated),
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating certificate request by edit token");
    res.status(500).json({ error: err.message || "Failed to update request" });
  }
});

// ── POST /requests/resend-edit-link — Send Private Edit Link by Email ─────────
router.post("/requests/resend-edit-link", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const { data: rows } = await supabase
      .from("certificate_requests")
      .select("*")
      .eq("email", email)
      .in("status", ["pending", "in_review"])
      .order("created_at", { ascending: false })
      .limit(1);

    const existing = rows?.[0];
    if (existing) {
      let editToken = existing.edit_token;
      if (!editToken) {
        editToken = randomUUID();
        await supabase
          .from("certificate_requests")
          .update({ edit_token: editToken })
          .eq("id", existing.id);
      }
      const editUrl = `${getAppBaseUrl()}/support?edit=${editToken}`;
      await sendSubmissionEditLinkEmail({
        fullName: existing.full_name,
        email: existing.email,
        portalTitle: "Certificate Support & Corrections",
        editUrl,
        referenceLabel: existing.id,
      }).catch((err) => logger.error({ err }, "Failed to email certificate request edit link"));
    }

    res.json({
      success: true,
      message:
        "If an active support or correction request exists for that email address, your private edit link has been sent to your inbox.",
    });
  } catch (err: any) {
    logger.error({ err }, "Error resending request edit link");
    res.status(500).json({ error: err.message || "Failed to process edit link request" });
  }
});

// ── GET /requests — Admin list with search and filters ────────────────────────
router.get("/requests", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { status, certificateType, requestType, search } = req.query as Record<string, string>;

    let records = await fetchAllRows((from, to) =>
      supabase
        .from("certificate_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .range(from, to),
    );

    if (status && status !== "all") {
      records = records.filter((r) => r.status === status);
    }
    if (certificateType && certificateType !== "all") {
      records = records.filter((r) => r.certificate_type === certificateType);
    }
    if (requestType && requestType !== "all") {
      records = records.filter((r) => r.request_type === requestType);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      records = records.filter(
        (r) =>
          r.full_name?.toLowerCase().includes(q) ||
          r.email?.toLowerCase().includes(q) ||
          r.membership_number?.toLowerCase().includes(q) ||
          r.conference_code?.toLowerCase().includes(q) ||
          r.correction_details?.toLowerCase().includes(q),
      );
    }

    res.json({
      total: records.length,
      requests: records,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching certificate requests");
    res.status(500).json({ error: err.message || "Failed to fetch requests" });
  }
});

// ── PATCH /requests/:id — Admin update status and notes ──────────────────────
router.patch("/requests/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body;

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (status) updatePayload.status = status;
    if (adminNotes !== undefined) updatePayload.admin_notes = adminNotes;

    const { data: dbData, error: dbError } = await supabase
      .from("certificate_requests")
      .update(updatePayload)
      .eq("id", id)
      .select();

    if (dbError) {
      logger.error({ dbError, id }, "Failed to update certificate request");
      res.status(500).json({ error: dbError.message || "Failed to update request" });
      return;
    }

    if (!dbData || dbData.length === 0) {
      res.status(404).json({ error: "Certificate request not found" });
      return;
    }

    res.json({
      success: true,
      message: "Request updated successfully",
      record: dbData[0],
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating certificate request");
    res.status(500).json({ error: err.message || "Failed to update request" });
  }
});

// ── DELETE /requests/:id — Admin delete request ──────────────────────────────
router.delete("/requests/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { id } = req.params;

    const { error: dbError } = await supabase
      .from("certificate_requests")
      .delete()
      .eq("id", id);

    if (dbError) {
      logger.error({ dbError, id }, "Failed to delete certificate request");
      res.status(500).json({ error: dbError.message || "Failed to delete request" });
      return;
    }

    res.json({ success: true, message: "Request deleted successfully" });
  } catch (err: any) {
    logger.error({ err }, "Error deleting certificate request");
    res.status(500).json({ error: err.message || "Failed to delete request" });
  }
});

export default router;
