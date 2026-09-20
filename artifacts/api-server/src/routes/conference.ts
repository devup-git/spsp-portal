import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { generateConferenceCertificatePdf, generateConferenceVerificationCode } from "../lib/confCertGen";
import { sendConferenceCertificateEmail } from "../lib/confEmail";
import { logger } from "../lib/logger";
import { randomUUID } from "crypto";
import { requireAuth } from "../middlewares/auth";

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
    emailSent: row.email_sent ?? false,
    status: row.status,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

async function getNextConferenceSerial(): Promise<number> {
  const pattern = "SPSP-CONF-%";
  const { data: rows, error } = await supabase
    .from("conference_participants")
    .select("verification_code")
    .like("verification_code", pattern);

  if (error) {
    logger.error({ error }, "Failed to get next conference serial");
    throw new Error(`Failed to determine conference serial: ${error.message}`);
  }

  let maxSerial = 0;
  if (rows && rows.length > 0) {
    for (const row of rows) {
      if (row.verification_code) {
        const parts = row.verification_code.split("-");
        const serialStr = parts[parts.length - 1];
        const parsed = parseInt(serialStr, 10);
        if (!isNaN(parsed) && parsed > maxSerial) {
          maxSerial = parsed;
        }
      }
    }
  }
  return maxSerial + 1;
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

  // Generate PDF
  const pdfBytes = await generateConferenceCertificatePdf({
    fullName: data.fullName,
    paperTitle: data.paperTitle,
    verificationCode,
  });

  // Upload PDF to Supabase Storage
  const pdfFilename = `conf-${verificationCode}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from("certificates")
    .upload(pdfFilename, pdfBytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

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

// ── POST /conference/participants — Register a single participant ─────────────
router.post("/conference/participants", requireAuth, async (req, res): Promise<void> => {
  try {
    const { fullName, email, paperTitle, institution, sendEmail } = req.body;

    if (!fullName || !paperTitle) {
      res.status(400).json({ error: "fullName and paperTitle are required." });
      return;
    }

    const { record, pdfBytes } = await createParticipantRecord({
      fullName,
      email: email || null,
      paperTitle,
      institution: institution || null,
    });

    const mapped = mapDbRow(record);

    // Send email if requested and email is provided
    if (sendEmail && email) {
      const baseUrl = getBaseUrl();
      const downloadUrl = `${baseUrl}/conference/download/${record.download_token}`;
      sendConferenceCertificateEmail({
        fullName,
        email: email.trim().toLowerCase(),
        paperTitle,
        downloadUrl,
        verificationCode: record.verification_code,
      }).then(async (sent) => {
        if (sent) {
          await supabase.from("conference_participants").update({ email_sent: true }).eq("id", record.id);
        }
      }).catch(err => {
        logger.error({ err, email }, "Failed to send conference certificate email");
      });
    }

    res.status(201).json(mapped);
  } catch (err: any) {
    logger.error({ err }, "Error creating conference participant");
    res.status(500).json({ error: err.message || "Failed to create participant" });
  }
});

// ── POST /conference/participants/bulk — Bulk register participants ───────────
router.post("/conference/participants/bulk", requireAuth, async (req, res): Promise<void> => {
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
        results.push(mapped);
        succeeded++;

        // Send email in background if requested
        if (sendEmails && rec.email) {
          const baseUrl = getBaseUrl();
          const downloadUrl = `${baseUrl}/conference/download/${record.download_token}`;
          sendConferenceCertificateEmail({
            fullName: rec.fullName,
            email: rec.email.trim().toLowerCase(),
            paperTitle: rec.paperTitle,
            downloadUrl,
            verificationCode: record.verification_code,
          }).then(async (sent) => {
            if (sent) {
              await supabase.from("conference_participants").update({ email_sent: true }).eq("id", record.id);
            }
          }).catch(err => {
            logger.error({ err, email: rec.email }, "Bulk conference email failed");
          });
        }
      } catch (err: any) {
        logger.error({ err, record: rec }, "Bulk conference participant failed");
        errors.push({ index: i, error: err.message || "Unknown error", record: rec });
        failed++;
      }
    }

    res.status(201).json({ succeeded, failed, total: records.length, participants: results, errors });
  } catch (err: any) {
    logger.error({ err }, "Error in bulk conference participant creation");
    res.status(500).json({ error: err.message || "Failed to process bulk registration" });
  }
});

// ── GET /conference/participants — List all participants ──────────────────────
router.get("/conference/participants", requireAuth, async (req, res): Promise<void> => {
  try {
    const { search, emailStatus, page = "1", limit = "50" } = req.query;
    const pageNum = parseInt(String(page), 10) || 1;
    const limitNum = parseInt(String(limit), 10) || 50;
    const offset = (pageNum - 1) * limitNum;

    let query = supabase.from("conference_participants").select("*", { count: "exact" });

    if (search) {
      const q = `%${search}%`;
      query = query.or(`full_name.ilike.${q},paper_title.ilike.${q},email.ilike.${q},verification_code.ilike.${q}`);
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
router.get("/conference/participants/stats", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("conference_participants")
      .select("id, email_sent, status");

    if (error) throw error;

    const all = rows || [];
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
router.get("/conference/participants/:id", requireAuth, async (req, res): Promise<void> => {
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
router.delete("/conference/participants/:id", requireAuth, async (req, res): Promise<void> => {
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
router.post("/conference/participants/:id/regenerate", requireAuth, async (req, res): Promise<void> => {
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
    const { error: uploadError } = await supabase.storage
      .from("certificates")
      .upload(pdfFilename, pdfBytes, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`Storage upload failed: ${uploadError.message}`);
    }

    res.json({
      success: true,
      message: "Certificate PDF regenerated successfully",
      verificationCode: p.verification_code,
      pdfUrl: `/api/conference/pdf/${pdfFilename}`,
    });
  } catch (err: any) {
    logger.error({ err }, "Error regenerating conference certificate");
    res.status(500).json({ error: err.message || "Failed to regenerate certificate" });
  }
});

// ── POST /conference/participants/bulk-regenerate — Bulk regenerate conference certificates ─
router.post("/conference/participants/bulk-regenerate", requireAuth, async (req, res): Promise<void> => {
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
        const pdfBytes = await generateConferenceCertificatePdf({
          fullName: p.full_name,
          paperTitle: p.paper_title,
          verificationCode: p.verification_code,
        });

        const pdfFilename = `conf-${p.verification_code}.pdf`;
        const { error: uploadError } = await supabase.storage
          .from("certificates")
          .upload(pdfFilename, pdfBytes, {
            contentType: "application/pdf",
            upsert: true,
          });

        if (uploadError) throw uploadError;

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
router.post("/conference/participants/:id/send-email", requireAuth, async (req, res): Promise<void> => {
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
router.post("/conference/participants/bulk-send-emails", requireAuth, async (req, res): Promise<void> => {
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

    // Process in background
    (async () => {
      for (const p of rows) {
        if (!p.email || !p.email.includes("@")) {
          skippedCount++;
          continue;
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
          }
        } catch (err) {
          logger.error({ err, id: p.id }, "Bulk conference email item failed");
        }
      }
      logger.info({ sentCount, skippedCount }, "Bulk conference email batch complete");
    })();

    res.json({
      success: true,
      message: `Initiated email dispatch for ${rows.filter(r => r.email).length} participants`,
      totalSelected: rows.length,
      withEmail: rows.filter(r => r.email).length,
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

    // Regenerate on the fly if missing
    const pdfBytes = await generateConferenceCertificatePdf({
      fullName: p.full_name,
      paperTitle: p.paper_title,
      verificationCode: p.verification_code,
    });

    await supabase.storage.from("certificates").upload(pdfFilename, pdfBytes, { contentType: "application/pdf", upsert: true });

    const safeName = p.full_name.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="SPSP_Conference_Certificate_${safeName}.pdf"`);
    res.setHeader("Content-Length", pdfBytes.length);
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
    const rawCode = req.params.code || req.query.code || req.query.q || "";
    const joined = Array.isArray(rawCode) ? rawCode.join("/") : String(rawCode);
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

// ── GET /conference/pdf/:filename — Serve stored conference PDF ──────────────
router.get("/conference/pdf/:filename", async (req, res): Promise<void> => {
  const filename = req.params.filename as string;
  if (!filename || !/^conf-[\w-]+\.pdf$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  try {
    const { data: fileBlob, error } = await supabase.storage
      .from("certificates")
      .download(filename);

    if (error || !fileBlob) {
      res.status(404).json({ error: "PDF not found in storage" });
      return;
    }

    const buffer = Buffer.from(await fileBlob.arrayBuffer());
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err: any) {
    logger.error({ err, filename }, "Error serving conference PDF");
    res.status(500).json({ error: err.message || "Failed to serve PDF" });
  }
});

export default router;
