import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { generateConferenceCertificatePdf, generateConferenceVerificationCode } from "../lib/confCertGen";
import { sendConferenceCertificateEmail } from "../lib/confEmail";
import { getAppBaseUrl, sendSubmissionEditLinkEmail } from "../lib/email";
import { logger } from "../lib/logger";
import { randomUUID } from "crypto";
import { requireAdmin, hasValidAdminSession } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import { fetchAllRows, buildSafeIlikePattern } from "../lib/supabaseQuery";
import { runWithConcurrency } from "../lib/asyncBatch";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─────────────────────────────────────────────────────────────────────────────
// CONFERENCE PARTICIPATION CERTIFICATE ROUTES
// ─────────────────────────────────────────────────────────────────────────────
// Separate from membership certificates. Manages conference participants
// who registered and presented papers at the 20th SPSP Conference.
// ─────────────────────────────────────────────────────────────────────────────

const router: IRouter = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

function getBaseUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.REPLIT_DOMAINS) return `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`;
  return "https://spsp.org.ng";
}

function normalizeConfName(s?: string | null): string {
  return (s || "")
    .toLowerCase()
    .replace(/^(dr|prof|mr|mrs|ms|miss|chief|engr|barr|arc|hon|rev|pastor|alhaji|hajiya)\.?\s+/gi, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeConfPaper(s?: string | null): string {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mapDbRow(row: any) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email ?? null,
    paperTitle: row.paper_title,
    institution: row.institution ?? null,
    verificationCode: row.verification_code,
    verificationUrl: row.verification_url,
    pdfUrl: row.pdf_url ?? null,
    downloadToken: row.download_token,
    editToken: row.edit_token ?? null,
    emailSent: row.email_sent ?? false,
    status: row.status,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

async function ensureConferenceSerialNotTaken(startSerial: number): Promise<number> {
  let serial = startSerial;
  for (let attempt = 0; attempt < 500; attempt++) {
    const candidate = generateConferenceVerificationCode(serial);
    const { data, error } = await supabase
      .from("conference_participants")
      .select("id")
      .eq("verification_code", candidate)
      .limit(1);

    if (error) {
      logger.warn({ error: error.message }, "Warning while checking conference serial uniqueness");
      return serial;
    }
    if (!data || data.length === 0) {
      return serial;
    }
    serial++;
  }
  return serial;
}

async function getNextConferenceSerial(): Promise<number> {
  const prefix = "SPSP-CONF-";
  let candidateSerial: number | null = null;

  try {
    const { data: rpcSerial, error: rpcErr } = await supabase.rpc("next_conference_serial", {
      p_prefix: prefix,
    });
    if (!rpcErr && typeof rpcSerial === "number") {
      candidateSerial = rpcSerial;
    } else if (rpcErr) {
      logger.warn({ err: rpcErr.message }, "next_conference_serial RPC returned error, using paginated fallback");
    }
  } catch (err: any) {
    logger.warn({ err: err?.message || err }, "next_conference_serial RPC call failed, using paginated fallback");
  }

  if (candidateSerial === null) {
    const rows = await fetchAllRows<{ verification_code: string | null }>((from, to) =>
      supabase
        .from("conference_participants")
        .select("verification_code")
        .like("verification_code", `${prefix}%`)
        .range(from, to),
    );

    let maxSerial = 0;
    for (const row of rows) {
      if (row.verification_code) {
        const parts = row.verification_code.split("-");
        const parsed = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(parsed) && parsed > maxSerial) {
          maxSerial = parsed;
        }
      }
    }
    candidateSerial = maxSerial + 1;
  }

  return ensureConferenceSerialNotTaken(candidateSerial);
}

async function createParticipantRecord(data: {
  fullName: string;
  email?: string | null;
  paperTitle: string;
  institution?: string | null;
}): Promise<{ record: any; pdfBytes: Uint8Array }> {
  const serial = await getNextConferenceSerial();
  const verificationCode = generateConferenceVerificationCode(serial);
  const downloadToken = randomUUID();
  const baseUrl = getBaseUrl();
  const verificationUrl = `${baseUrl}/conference/verify/${verificationCode}`;
  const downloadUrl = `${baseUrl}/conference/download/${downloadToken}`;

  // Generate PDF in memory to validate formatting
  const pdfBytes = await generateConferenceCertificatePdf({
    fullName: data.fullName,
    paperTitle: data.paperTitle,
    verificationCode,
  });

  const pdfFilename = `conf-${verificationCode}.pdf`;
  const pdfUrl = `/api/conference/pdf/${pdfFilename}`;

  // Insert into database
  const { data: insertedRows, error: insertError } = await supabase
    .from("conference_participants")
    .insert({
      full_name: data.fullName.trim(),
      email: data.email?.trim().toLowerCase() || null,
      paper_title: data.paperTitle.trim(),
      institution: data.institution?.trim() || null,
      verification_code: verificationCode,
      verification_url: verificationUrl,
      pdf_url: pdfUrl,
      download_token: downloadToken,
      edit_token: randomUUID(),
      email_sent: false,
      status: "active",
    })
    .select();

  if (insertError) throw insertError;
  if (!insertedRows || insertedRows.length === 0) throw new Error("No record returned after insert");

  return { record: insertedRows[0], pdfBytes };
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN ROUTES
// ─────────────────────────────────────────────────────────────────────────────

// ── POST /conference/participants — Register a single participant (Shared Registration Form) ──
router.post("/conference/participants", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const { fullName, email, paperTitle, institution, sendEmail } = req.body;

    if (!fullName || !paperTitle) {
      res.status(400).json({ error: "fullName and paperTitle are required." });
      return;
    }

    const isAdmin = await hasValidAdminSession(req);
    const targetNameKey = normalizeConfName(fullName);
    const targetPaperKey = normalizeConfPaper(paperTitle);
    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
    let record: any = null;
    let deduplicated = false;

    const candidates = await fetchAllRows((from, to) =>
      supabase
        .from("conference_participants")
        .select("*")
        .eq("status", "active")
        .range(from, to),
    );

    const existingByEmail =
      !isAdmin && normalizedEmail
        ? candidates.find((r) => (r.email || "").trim().toLowerCase() === normalizedEmail)
        : undefined;

    const existingByNameAndPaper =
      targetNameKey && targetPaperKey
        ? candidates.find(
            (r) =>
              normalizeConfName(r.full_name) === targetNameKey &&
              normalizeConfPaper(r.paper_title) === targetPaperKey,
          )
        : undefined;

    const duplicate = existingByEmail || existingByNameAndPaper;

    if (duplicate && !isAdmin) {
      res.status(409).json({
        error:
          "A conference registration for this email or paper title already exists. Duplicate registrations are not allowed—please edit your existing registration instead.",
        code: "DUPLICATE_SUBMISSION",
        canResendEditLink: Boolean(duplicate.email),
      });
      return;
    }

    if (duplicate && isAdmin && existingByNameAndPaper) {
      deduplicated = true;
      const updates: Record<string, any> = {};
      const cleanEmail = normalizedEmail;
      const cleanInst = institution?.trim() || null;
      if (cleanEmail && cleanEmail !== duplicate.email) updates.email = cleanEmail;
      if (cleanInst && cleanInst !== duplicate.institution) updates.institution = cleanInst;

      if (Object.keys(updates).length > 0) {
        const { data: updatedRows } = await supabase
          .from("conference_participants")
          .update({ ...updates, updated_at: new Date().toISOString() })
          .eq("id", duplicate.id)
          .select();
        record = updatedRows?.[0] || { ...duplicate, ...updates };
      } else {
        record = duplicate;
      }
    }

    if (!record) {
      const created = await createParticipantRecord({
        fullName,
        email: email || null,
        paperTitle,
        institution: institution || null,
      });
      record = created.record;
    }

    const mapped = mapDbRow(record);

    // Send email synchronously if requested and email is provided
    if (sendEmail && email) {
      const baseUrl = getBaseUrl();
      const downloadUrl = `${baseUrl}/conference/download/${record.download_token}`;
      try {
        const sent = await sendConferenceCertificateEmail({
          fullName: record.full_name,
          email: email.trim().toLowerCase(),
          paperTitle: record.paper_title,
          downloadUrl,
          verificationCode: record.verification_code,
        });
        if (sent) {
          await supabase.from("conference_participants").update({ email_sent: true }).eq("id", record.id);
          mapped.emailSent = true;
        }
      } catch (err) {
        logger.error({ err, email }, "Failed to send conference certificate email");
      }
    }

    res.status(deduplicated ? 200 : 201).json({
      ...mapped,
      editToken: mapped.editToken,
      participant: mapped,
      deduplicated,
    });
  } catch (err: any) {
    logger.error({ err }, "Error creating conference participant");
    res.status(500).json({ error: err.message || "Failed to create participant" });
  }
});

// ── GET /conference/participants/submission/:token — Load Own Participant for Edit Mode ─
router.get("/conference/participants/submission/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const { data, error } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: "Conference registration not found for this edit link" });
      return;
    }
    res.json({ participant: mapDbRow(data) });
  } catch (err: any) {
    logger.error({ err }, "Error loading conference participant by edit token");
    res.status(500).json({ error: err.message || "Failed to load registration" });
  }
});

// ── PATCH /conference/participants/submission/:token — Edit Own Conference Registration Only ─
router.patch("/conference/participants/submission/:token", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const { data: existing, error: fetchErr } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      res.status(404).json({ error: "Conference registration not found for this edit link" });
      return;
    }

    const { fullName, email, paperTitle, institution } = req.body;
    const nextFullName = typeof fullName === "string" && fullName.trim() ? fullName.trim() : existing.full_name;
    const nextPaperTitle = typeof paperTitle === "string" && paperTitle.trim() ? paperTitle.trim() : existing.paper_title;
    const nextEmail = email !== undefined ? (email ? String(email).trim().toLowerCase() : null) : existing.email;

    const candidates = await fetchAllRows((from, to) =>
      supabase
        .from("conference_participants")
        .select("id, full_name, paper_title, email")
        .eq("status", "active")
        .range(from, to),
    );

    if (nextEmail && nextEmail !== (existing.email || "").trim().toLowerCase()) {
      const emailClash = candidates.find(
        (r) => r.id !== existing.id && (r.email || "").trim().toLowerCase() === nextEmail,
      );
      if (emailClash) {
        res.status(409).json({
          error: "Another conference registration already uses that email address.",
          code: "DUPLICATE_SUBMISSION",
        });
        return;
      }
    }

    const targetNameKey = normalizeConfName(nextFullName);
    const targetPaperKey = normalizeConfPaper(nextPaperTitle);
    const paperClash = candidates.find(
      (r) =>
        r.id !== existing.id &&
        normalizeConfName(r.full_name) === targetNameKey &&
        normalizeConfPaper(r.paper_title) === targetPaperKey,
    );
    if (paperClash) {
      res.status(409).json({
        error: "Another conference registration already matches that participant name and paper title.",
        code: "DUPLICATE_SUBMISSION",
      });
      return;
    }

    const { data: updated, error: updErr } = await supabase
      .from("conference_participants")
      .update({
        full_name: nextFullName,
        email: nextEmail,
        paper_title: nextPaperTitle,
        institution: institution !== undefined ? (institution ? String(institution).trim() : null) : existing.institution,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select()
      .single();

    if (updErr) throw updErr;

    res.json({
      success: true,
      message: "Your existing conference registration has been updated.",
      participant: mapDbRow(updated),
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating conference participant by edit token");
    res.status(500).json({ error: err.message || "Failed to update registration" });
  }
});

// ── POST /conference/participants/resend-edit-link — Email Private Edit Link ──
router.post("/conference/participants/resend-edit-link", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const { data: rows } = await supabase
      .from("conference_participants")
      .select("*")
      .ilike("email", email)
      .eq("status", "active")
      .limit(1);

    const existing = rows?.[0];
    if (existing) {
      let editToken = existing.edit_token;
      if (!editToken) {
        editToken = randomUUID();
        await supabase
          .from("conference_participants")
          .update({ edit_token: editToken })
          .eq("id", existing.id);
      }
      const editUrl = `${getAppBaseUrl()}/conference/register?edit=${editToken}`;
      await sendSubmissionEditLinkEmail({
        fullName: existing.full_name,
        email: existing.email,
        portalTitle: "20th SPSP Conference Registration",
        editUrl,
        referenceLabel: existing.verification_code,
      }).catch((err) => logger.error({ err }, "Failed to email conference edit link"));
    }

    res.json({
      success: true,
      message:
        "If an active conference registration exists for that email address, your private edit link has been sent to your inbox.",
    });
  } catch (err: any) {
    logger.error({ err }, "Error resending conference edit link");
    res.status(500).json({ error: err.message || "Failed to process edit link request" });
  }
});

// ── POST /conference/participants/bulk — Bulk register participants ───────────
router.post("/conference/participants/bulk", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { records, sendEmails } = req.body;

    if (!Array.isArray(records) || records.length === 0) {
      res.status(400).json({ error: "records must be a non-empty array." });
      return;
    }

    let succeeded = 0;
    let failed = 0;
    const results: any[] = [];
    const errors: any[] = [];
    const emailTasks: Array<{ resultIndex: number; record: any; email: string }> = [];

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      try {
        if (!rec.fullName || !rec.paperTitle) {
          throw new Error("fullName and paperTitle are required");
        }

        const { record } = await createParticipantRecord({
          fullName: rec.fullName,
          email: rec.email || null,
          paperTitle: rec.paperTitle,
          institution: rec.institution || null,
        });

        const mapped = mapDbRow(record);
        const resultIndex = results.length;
        results.push(mapped);
        succeeded++;

        if (sendEmails && rec.email) {
          emailTasks.push({
            resultIndex,
            record,
            email: rec.email.trim().toLowerCase(),
          });
        }
      } catch (err: any) {
        logger.error({ err, record: rec }, "Bulk conference participant failed");
        errors.push({ index: i, error: err.message || "Unknown error", record: rec });
        failed++;
      }
    }

    if (emailTasks.length > 0) {
      const baseUrl = getBaseUrl();
      await runWithConcurrency(emailTasks, 5, async (task) => {
        try {
          const downloadUrl = `${baseUrl}/conference/download/${task.record.download_token}`;
          const sent = await sendConferenceCertificateEmail({
            fullName: task.record.full_name,
            email: task.email,
            paperTitle: task.record.paper_title,
            downloadUrl,
            verificationCode: task.record.verification_code,
          });
          if (sent) {
            await supabase.from("conference_participants").update({ email_sent: true }).eq("id", task.record.id);
            if (results[task.resultIndex]) {
              results[task.resultIndex].emailSent = true;
            }
          }
        } catch (err) {
          logger.error({ err, email: task.email }, "Bulk conference email failed");
        }
      });
    }

    res.status(201).json({ succeeded, failed, total: records.length, participants: results, errors });
  } catch (err: any) {
    logger.error({ err }, "Error in bulk conference participant creation");
    res.status(500).json({ error: err.message || "Failed to process bulk registration" });
  }
});

// ── GET /conference/participants — List all participants ──────────────────────
router.get("/conference/participants", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { search, emailStatus, page = "1", limit = "50" } = req.query;
    const pageNum = parseInt(String(page), 10) || 1;
    const limitNum = parseInt(String(limit), 10) || 50;
    const offset = (pageNum - 1) * limitNum;

    let query = supabase.from("conference_participants").select("*", { count: "exact" });

    if (search) {
      const pattern = buildSafeIlikePattern(String(search));
      query = query.or(`full_name.ilike.${pattern},paper_title.ilike.${pattern},email.ilike.${pattern},verification_code.ilike.${pattern}`);
    }

    if (emailStatus === "sent") {
      query = query.eq("email_sent", true);
    } else if (emailStatus === "pending") {
      query = query.eq("email_sent", false);
    }

    const { data: rows, count, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + limitNum - 1);

    if (error) throw error;

    res.json({
      participants: (rows ?? []).map(mapDbRow),
      total: count ?? 0,
      page: pageNum,
      limit: limitNum,
    });
  } catch (err: any) {
    logger.error({ err }, "Error listing conference participants");
    res.status(500).json({ error: err.message || "Failed to list participants" });
  }
});

// ── GET /conference/participants/stats ────────────────────────────────────────
router.get("/conference/participants/stats", requireAdmin, async (req, res): Promise<void> => {
  try {
    const all = await fetchAllRows<{ id: string; email_sent: boolean; status: string }>((from, to) =>
      supabase
        .from("conference_participants")
        .select("id, email_sent, status")
        .range(from, to),
    );
    res.json({
      total: all.length,
      emailSent: all.filter(r => r.email_sent).length,
      emailPending: all.filter(r => !r.email_sent).length,
      active: all.filter(r => r.status === "active").length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching conference stats");
    res.status(500).json({ error: err.message || "Failed to fetch stats" });
  }
});

// ── GET /conference/participants/:id — Get a single participant ───────────────
router.get("/conference/participants/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("id", req.params.id);

    if (error) throw error;
    if (!rows || rows.length === 0) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    res.json(mapDbRow(rows[0]));
  } catch (err: any) {
    logger.error({ err }, "Error fetching conference participant");
    res.status(500).json({ error: err.message || "Failed to fetch participant" });
  }
});

// ── DELETE /conference/participants/:id ───────────────────────────────────────
router.delete("/conference/participants/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { data: rows, error: getErr } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("id", req.params.id);

    if (getErr || !rows || rows.length === 0) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    const participant = rows[0];

    // Remove PDF from storage
    const pdfFilename = `conf-${participant.verification_code}.pdf`;
    await supabase.storage.from("certificates").remove([pdfFilename]);

    // Delete from database
    const { error: delErr } = await supabase
      .from("conference_participants")
      .delete()
      .eq("id", req.params.id);

    if (delErr) throw delErr;

    res.json({ success: true });
  } catch (err: any) {
    logger.error({ err }, "Error deleting conference participant");
    res.status(500).json({ error: err.message || "Failed to delete participant" });
  }
});

// ── POST /conference/participants/:id/regenerate — Regenerate single conference certificate PDF ─
router.post(["/conference/participants/:id/regenerate", "/conference/participants/:id/regenerate-pdf"], requireAdmin, async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("id", req.params.id);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    const p = rows[0];
    const pdfBytes = await generateConferenceCertificatePdf({
      fullName: p.full_name,
      paperTitle: p.paper_title,
      verificationCode: p.verification_code,
    });

    const pdfFilename = `conf-${p.verification_code}.pdf`;
    const pdfUrl = `/api/conference/pdf/${pdfFilename}`;
    await supabase.from("conference_participants").update({ pdf_url: pdfUrl }).eq("id", p.id);

    res.json({
      success: true,
      message: "Certificate PDF regenerated successfully",
      verificationCode: p.verification_code,
      pdfUrl,
    });
  } catch (err: any) {
    logger.error({ err }, "Error regenerating conference certificate");
    res.status(500).json({ error: err.message || "Failed to regenerate certificate" });
  }
});

// ── POST /conference/participants/bulk-regenerate — Bulk regenerate conference certificates ─
router.post("/conference/participants/bulk-regenerate", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { ids } = req.body || {};
    let query = supabase.from("conference_participants").select("*");

    if (Array.isArray(ids) && ids.length > 0) {
      query = query.in("id", ids);
    } else {
      query = query.eq("status", "active");
    }

    const { data: rows, error } = await query;

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "No matching conference participants found", total: 0, succeededCount: 0, failedCount: 0 });
      return;
    }

    let succeededCount = 0;
    let failedCount = 0;
    const failures: any[] = [];
    const results: any[] = [];

    for (const p of rows) {
      try {
        const pdfFilename = `conf-${p.verification_code}.pdf`;
        const pdfUrl = `/api/conference/pdf/${pdfFilename}`;
        await supabase.from("conference_participants").update({ pdf_url: pdfUrl }).eq("id", p.id);

        succeededCount++;
        results.push({
          id: p.id,
          fullName: p.full_name,
          verificationCode: p.verification_code,
          pdfUrl,
        });
      } catch (err: any) {
        logger.error({ err, id: p.id, name: p.full_name }, "Failed to regenerate conference certificate in bulk");
        failedCount++;
        failures.push({
          id: p.id,
          fullName: p.full_name,
          error: err.message || "Failed to regenerate",
        });
      }
    }

    res.json({
      success: succeededCount > 0,
      total: rows.length,
      succeededCount,
      failedCount,
      failures,
      results,
      message: `Successfully regenerated ${succeededCount} of ${rows.length} conference certificates.`,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in bulk conference regeneration");
    res.status(500).json({ error: err.message || "Failed to process bulk regeneration" });
  }
});

// ── POST /conference/participants/:id/send-email — Send/resend download email ─
router.post("/conference/participants/:id/send-email", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("id", req.params.id);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Participant not found" });
      return;
    }

    const p = rows[0];
    const targetEmail = req.body?.email?.trim().toLowerCase() || p.email;

    if (!targetEmail || !targetEmail.includes("@")) {
      res.status(400).json({ error: "No valid email address for this participant." });
      return;
    }

    // Update email if changed
    if (req.body?.email && targetEmail !== p.email) {
      await supabase.from("conference_participants").update({ email: targetEmail }).eq("id", p.id);
    }

    const baseUrl = getBaseUrl();
    const downloadUrl = `${baseUrl}/conference/download/${p.download_token}`;

    const sent = await sendConferenceCertificateEmail({
      fullName: p.full_name,
      email: targetEmail,
      paperTitle: p.paper_title,
      downloadUrl,
      verificationCode: p.verification_code,
    });

    if (sent) {
      await supabase.from("conference_participants").update({ email_sent: true }).eq("id", p.id);
    }

    res.json({
      success: sent,
      message: sent ? `Certificate download link sent to ${targetEmail}` : "Failed to send email",
    });
  } catch (err: any) {
    logger.error({ err }, "Error sending conference email");
    res.status(500).json({ error: err.message || "Failed to send email" });
  }
});

// ── POST /conference/participants/bulk-send-emails — Bulk email dispatch ──────
router.post("/conference/participants/bulk-send-emails", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: "ids must be a non-empty array" });
      return;
    }

    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .in("id", ids);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "No matching participants found" });
      return;
    }

    const baseUrl = getBaseUrl();
    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    await runWithConcurrency(rows, 5, async (p) => {
      if (!p.email || !p.email.includes("@")) {
        skippedCount++;
        return;
      }

      try {
        const downloadUrl = `${baseUrl}/conference/download/${p.download_token}`;
        const sent = await sendConferenceCertificateEmail({
          fullName: p.full_name,
          email: p.email,
          paperTitle: p.paper_title,
          downloadUrl,
          verificationCode: p.verification_code,
        });

        if (sent) {
          await supabase.from("conference_participants").update({ email_sent: true }).eq("id", p.id);
          sentCount++;
        } else {
          failedCount++;
        }
      } catch (err) {
        failedCount++;
        logger.error({ err, id: p.id }, "Bulk conference email item failed");
      }
    });

    logger.info({ sentCount, skippedCount, failedCount }, "Bulk conference email batch complete");

    res.json({
      success: true,
      message: `Dispatched ${sentCount} conference email(s) (${skippedCount} missing email, ${failedCount} failed).`,
      totalSelected: rows.length,
      withEmail: rows.filter(r => r.email).length,
      sentCount,
      skippedCount,
      failedCount,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in bulk conference email dispatch");
    res.status(500).json({ error: err.message || "Failed to process bulk emails" });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC ROUTES
// ─────────────────────────────────────────────────────────────────────────────

// ── GET /conference/download/:token — Public certificate download ────────────
router.get("/conference/download/:token", async (req, res): Promise<void> => {
  try {
    const { token } = req.params;

    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("download_token", token);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found. The download link may be invalid or expired." });
      return;
    }

    const p = rows[0];
    if (p.status !== "active") {
      res.status(403).json({ error: "This certificate is no longer available." });
      return;
    }

    // Try to serve from storage first
    const pdfFilename = `conf-${p.verification_code}.pdf`;
    const { data: fileBlob, error: dlError } = await supabase.storage
      .from("certificates")
      .download(pdfFilename);

    if (!dlError && fileBlob) {
      const buffer = Buffer.from(await fileBlob.arrayBuffer());
      const safeName = p.full_name.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="SPSP_Conference_Certificate_${safeName}.pdf"`);
      res.setHeader("Content-Length", buffer.length);
      res.send(buffer);
      return;
    }

    // Regenerate on the fly dynamically (avoid storing in bucket to prevent storage quota bloat)
    const pdfBytes = await generateConferenceCertificatePdf({
      fullName: p.full_name,
      paperTitle: p.paper_title,
      verificationCode: p.verification_code,
    });

    const safeName = p.full_name.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="SPSP_Conference_Certificate_${safeName}.pdf"`);
    res.setHeader("Content-Length", pdfBytes.length);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(Buffer.from(pdfBytes));
  } catch (err: any) {
    logger.error({ err }, "Error serving conference certificate download");
    res.status(500).json({ error: err.message || "Failed to serve certificate" });
  }
});

// ── GET /conference/download-info/:token — Public certificate info (for frontend) ──
router.get("/conference/download-info/:token", async (req, res): Promise<void> => {
  try {
    const { token } = req.params;
    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("full_name, paper_title, verification_code, status, institution")
      .eq("download_token", token);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const p = rows[0];
    res.json({
      fullName: p.full_name,
      paperTitle: p.paper_title,
      institution: p.institution,
      verificationCode: p.verification_code,
      status: p.status,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to fetch certificate info" });
  }
});

// ── GET /conference/verify/*code — Public verification ───────────────────────
router.get(["/conference/verify/*code", "/conference/verify"], async (req, res): Promise<void> => {
  try {
    const rawParam = (req.params as any).code || (req.params as any)["0"] || req.query.code || req.query.q || "";
    const joined = Array.isArray(rawParam) ? rawParam.join("/") : String(rawParam);
    const code = decodeURIComponent(joined).trim();

    if (!code) {
      res.status(400).json({ found: false, error: "Conference verification code is required." });
      return;
    }

    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("*")
      .ilike("verification_code", code);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ found: false, error: "No matching conference participation certificate found." });
      return;
    }

    const p = rows[0];
    res.json({
      found: true,
      participant: {
        fullName: p.full_name,
        paperTitle: p.paper_title,
        institution: p.institution,
        verificationCode: p.verification_code,
        status: p.status,
      },
    });
  } catch (err: any) {
    logger.error({ err }, "Error verifying conference certificate");
    res.status(500).json({ error: err.message || "Verification failed" });
  }
});

// ── GET /conference/pdf/:filename — Dynamic on-the-fly or cached PDF serving ─
router.get("/conference/pdf/:filename", async (req, res): Promise<void> => {
  const filename = req.params.filename as string;
  if (!filename || !/^conf-[\w-]+\.pdf$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename format" });
    return;
  }

  try {
    // 1. If cached in storage, serve directly
    const { data: fileBlob, error: storageErr } = await supabase.storage
      .from("certificates")
      .download(filename);

    if (!storageErr && fileBlob) {
      const buffer = Buffer.from(await fileBlob.arrayBuffer());
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      res.setHeader("Content-Length", buffer.length);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(buffer);
      return;
    }

    // 2. Generate on the fly dynamically (zero storage quota impact)
    const verificationCode = filename.replace(/^conf-/, "").replace(/\.pdf$/, "");
    const { data: rows, error: dbErr } = await supabase
      .from("conference_participants")
      .select("*")
      .eq("verification_code", verificationCode);

    if (dbErr || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate record not found" });
      return;
    }

    const p = rows[0];
    const pdfBytes = await generateConferenceCertificatePdf({
      fullName: p.full_name,
      paperTitle: p.paper_title,
      verificationCode: p.verification_code,
    });

    const safeName = p.full_name.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="SPSP_Conference_Certificate_${safeName}.pdf"`);
    res.setHeader("Content-Length", pdfBytes.length);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(Buffer.from(pdfBytes));
  } catch (err: any) {
    logger.error({ err, filename }, "Error serving conference PDF");
    res.status(500).json({ error: err.message || "Failed to serve PDF" });
  }
});

// ── GET /conference/duplicates — Audit database duplicates in conference participants ─
router.get("/conference/duplicates", requireAdmin, async (_req, res): Promise<void> => {
  try {
    const rows = await fetchAllRows((from, to) =>
      supabase
        .from("conference_participants")
        .select("id, full_name, email, paper_title, verification_code, status, email_sent, created_at")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .range(from, to),
    );

    const map = new Map<string, any[]>();
    for (const r of rows) {
      const normName = normalizeConfName(r.full_name);
      const normPaper = normalizeConfPaper(r.paper_title);
      if (!normName || !normPaper) continue;
      const dupKey = `${normName} || ${normPaper}`;
      const group = map.get(dupKey) || [];
      group.push(r);
      map.set(dupKey, group);
    }

    const duplicateGroups: Array<{
      key: string;
      fullName: string;
      count: number;
      records: any[];
    }> = [];

    for (const [key, records] of map.entries()) {
      if (records.length > 1) {
        duplicateGroups.push({
          key,
          fullName: records[0].full_name,
          count: records.length,
          records,
        });
      }
    }

    // Sort by count descending
    duplicateGroups.sort((a, b) => b.count - a.count);

    res.json({
      totalDuplicateGroups: duplicateGroups.length,
      totalRedundantRecords: duplicateGroups.reduce((acc, g) => acc + (g.count - 1), 0),
      groups: duplicateGroups,
    });
  } catch (err: any) {
    logger.error({ err }, "Error finding conference duplicates");
    res.status(500).json({ error: err.message || "Failed to find duplicates" });
  }
});

// ── POST /conference/resolve-duplicates — Merge or deduplicate conference participant records ─
router.post("/conference/resolve-duplicates", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { primaryId, duplicateIds, action = "revoke" } = req.body;
    if (!primaryId || !Array.isArray(duplicateIds) || duplicateIds.length === 0) {
      res.status(400).json({ error: "primaryId and duplicateIds array are required" });
      return;
    }

    if (action === "delete") {
      const { data: toRemove } = await supabase
        .from("conference_participants")
        .select("verification_code")
        .in("id", duplicateIds);

      const { error: delErr } = await supabase
        .from("conference_participants")
        .delete()
        .in("id", duplicateIds);
      if (delErr) throw delErr;

      const pdfNames = (toRemove || [])
        .map((r) => r.verification_code && `conf-${r.verification_code}.pdf`)
        .filter(Boolean) as string[];
      if (pdfNames.length > 0) {
        await supabase.storage.from("certificates").remove(pdfNames);
      }
    } else {
      // Mark as inactive / revoked
      const { error: updateErr } = await supabase
        .from("conference_participants")
        .update({ status: "revoked" })
        .in("id", duplicateIds);
      if (updateErr) throw updateErr;
    }

    res.json({
      success: true,
      message: `Successfully resolved ${duplicateIds.length} duplicate participant records.`,
      primaryId,
      resolvedIds: duplicateIds,
    });
  } catch (err: any) {
    logger.error({ err }, "Error resolving conference duplicates");
    res.status(500).json({ error: err.message || "Failed to resolve duplicates" });
  }
});

export default router;

