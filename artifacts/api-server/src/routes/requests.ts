import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAuth } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

const router: IRouter = Router();

const FALLBACK_STORE_PATH = path.resolve(process.cwd(), "data/certificate_requests.json");

async function loadFallbackStore(): Promise<any[]> {
  try {
    const data = await fs.readFile(FALLBACK_STORE_PATH, "utf-8");
    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function saveFallbackStore(records: any[]): Promise<void> {
  try {
    const dir = path.dirname(FALLBACK_STORE_PATH);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(FALLBACK_STORE_PATH, JSON.stringify(records, null, 2), "utf-8");
  } catch (err) {
    logger.error({ err }, "Failed to write fallback requests store");
  }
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

    // 1. Try Supabase insert
    const { data: dbData, error: dbError } = await supabase
      .from("certificate_requests")
      .insert(payload)
      .select();

    if (dbError) {
      logger.warn({ dbError }, "Supabase certificate_requests insert failed, saving to persistent fallback store");
      const records = await loadFallbackStore();
      records.unshift(payload);
      await saveFallbackStore(records);
    }

    res.status(201).json({
      success: true,
      message: "Your request has been received by the SPSP Secretariat. You will be notified once reviewed.",
      requestId: payload.id,
      request: payload,
    });
  } catch (err: any) {
    logger.error({ err }, "Error processing certificate request");
    res.status(500).json({ error: err.message || "Failed to submit request" });
  }
});

// ── GET /requests — Admin list with search and filters ────────────────────────
router.get("/requests", requireAuth, async (req, res): Promise<void> => {
  try {
    const { status, certificateType, requestType, search } = req.query as Record<string, string>;

    let records: any[] = [];
    const { data: dbRows, error: dbErr } = await supabase
      .from("certificate_requests")
      .select("*")
      .order("created_at", { ascending: false });

    if (!dbErr && dbRows) {
      records = dbRows;
    } else {
      records = await loadFallbackStore();
    }

    // Apply filtering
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
          r.correction_details?.toLowerCase().includes(q)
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
router.patch("/requests/:id", requireAuth, async (req, res): Promise<void> => {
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

    // Also update fallback store if needed
    const records = await loadFallbackStore();
    const idx = records.findIndex((r) => r.id === id);
    if (idx !== -1) {
      records[idx] = { ...records[idx], ...updatePayload };
      await saveFallbackStore(records);
    }

    res.json({
      success: true,
      message: "Request updated successfully",
      record: dbData?.[0] || records[idx] || { id, ...updatePayload },
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating certificate request");
    res.status(500).json({ error: err.message || "Failed to update request" });
  }
});

// ── DELETE /requests/:id — Admin delete request ──────────────────────────────
router.delete("/requests/:id", requireAuth, async (req, res): Promise<void> => {
  try {
    const { id } = req.params;

    await supabase.from("certificate_requests").delete().eq("id", id);

    const records = await loadFallbackStore();
    const filtered = records.filter((r) => r.id !== id);
    await saveFallbackStore(filtered);

    res.json({ success: true, message: "Request deleted successfully" });
  } catch (err: any) {
    logger.error({ err }, "Error deleting certificate request");
    res.status(500).json({ error: err.message || "Failed to delete request" });
  }
});

export default router;
