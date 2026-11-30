import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import { fetchAllRows } from "../lib/supabaseQuery";
import { randomUUID } from "crypto";

const router: IRouter = Router();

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

    const payload = {
      id: randomUUID(),
      request_type: requestType || "correction",
      certificate_type: certificateType || "membership",
      full_name: fullName.trim(),
      email: email.trim().toLowerCase(),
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

    res.status(201).json({
      success: true,
      message: "Your request has been received by the SPSP Secretariat. You will be notified once reviewed.",
      requestId: dbData?.id || payload.id,
      request: dbData || payload,
    });
  } catch (err: any) {
    logger.error({ err }, "Error processing certificate request");
    res.status(500).json({ error: err.message || "Failed to submit request" });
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
