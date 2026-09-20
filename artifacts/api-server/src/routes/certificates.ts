import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import {
  CreateCertificateBody,
  UpdateCertificateBody,
  GetCertificateParams,
  UpdateCertificateParams,
  RevokeCertificateParams,
  DownloadCertificateParams,
  ListCertificatesQueryParams,
  BulkCreateCertificatesBody,
  BulkRevokeCertificatesBody,
  BulkDeleteCertificatesBody,
} from "@workspace/api-zod";
import {
  generateVerificationCode,
  generateVerificationUrl,
  generateCertificatePdf,
  generateMembershipNumber,
  transformGoogleDriveUrl,
} from "../lib/certGen";
import { logger } from "../lib/logger";
import { sendCertificateEmail, sendHardcopyNotificationEmail } from "../lib/email";
import {
  pdfDownloadRateLimiter,
  writeRateLimiter,
  bulkEmailRateLimiter,
  bulkCertificateRateLimiter,
} from "../middlewares/rateLimit";
import { requireAuth } from "../middlewares/auth";
import { getPhotoStore, savePhotoMapping } from "../lib/dataStore";
import { getNextSerial, getNextSerialBatch, getCurrentMaxSerial } from "../lib/serial";
import { processAndStorePhoto } from "../lib/photoStorage";
import { randomUUID } from "crypto";

/** Compute cohort string from an issue date. E.g. "September 2026 National Induction" */
function computeCohort(issueDate: string | null | undefined): string {
  const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  try {
    const d = issueDate ? new Date(issueDate) : new Date();
    if (isNaN(d.getTime())) {
      const now = new Date();
      return `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()} National Induction`;
    }
    return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()} National Induction`;
  } catch {
    const now = new Date();
    return `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()} National Induction`;
  }
}

const router: IRouter = Router();

function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-]+/g, "")
    .replace(/\-\-+/g, "-");
}

let cachedPhotoStore: Record<string, string> = {};
let lastPhotoFetch = 0;
const PHOTO_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function refreshPhotoStoreIfNeeded(): Promise<void> {
  const now = Date.now();
  if (now - lastPhotoFetch > PHOTO_CACHE_TTL || Object.keys(cachedPhotoStore).length === 0) {
    try {
      cachedPhotoStore = await getPhotoStore();
      lastPhotoFetch = now;
    } catch {}
  }
}

// Initial load
refreshPhotoStoreIfNeeded().catch(() => {});
// Periodic refresh every 5 minutes
const photoRefreshTimer = setInterval(() => {
  refreshPhotoStoreIfNeeded().catch(() => {});
}, PHOTO_CACHE_TTL);
if (photoRefreshTimer.unref) {
  photoRefreshTimer.unref();
}

function mapDbRowToCert(row: any) {
  const photo = cachedPhotoStore[row.verification_code] || cachedPhotoStore[row.id] || row.photo_url || null;
  return {
    id: row.id,
    fullName: row.full_name,
    membershipNumber: row.membership_number,
    membershipCategory: row.membership_category,
    admissionDate: row.admission_date ?? null,
    issueDate: row.issue_date,
    expiryDate: row.expiry_date ?? null,
    verificationCode: row.verification_code,
    verificationUrl: row.verification_url,
    memberSlug: slugify(row.full_name),
    vanityUrl: `/member/${slugify(row.full_name)}`,
    pdfUrl: row.pdf_url ?? null,
    photoUrl: photo,
    email: row.email ?? null,
    emailSent: row.email_sent ?? false,
    emailSentAt: row.email_sent_at ?? null,
    cohort: row.cohort ?? null,
    status: row.status,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function mapCertToDbRow(data: any) {
  const row: Record<string, any> = {};
  if (data.fullName !== undefined) row.full_name = data.fullName;
  if (data.membershipNumber !== undefined) row.membership_number = data.membershipNumber;
  if (data.membershipCategory !== undefined) row.membership_category = data.membershipCategory;
  if (data.admissionDate !== undefined) row.admission_date = data.admissionDate;
  if (data.issueDate !== undefined) row.issue_date = data.issueDate;
  if (data.expiryDate !== undefined) row.expiry_date = data.expiryDate;
  if (data.verificationCode !== undefined) row.verification_code = data.verificationCode;
  if (data.verificationUrl !== undefined) row.verification_url = data.verificationUrl;
  if (data.pdfUrl !== undefined) row.pdf_url = data.pdfUrl;
  if (data.photoUrl !== undefined || data.photo_url !== undefined) row.photo_url = data.photoUrl ?? data.photo_url;
  if (data.email !== undefined) row.email = data.email;
  if (data.emailSent !== undefined) row.email_sent = data.emailSent;
  if (data.emailSentAt !== undefined) row.email_sent_at = data.emailSentAt;
  if (data.cohort !== undefined) row.cohort = data.cohort;
  if (data.status !== undefined) row.status = data.status;
  if (data.createdAt !== undefined || data.created_at !== undefined) row.created_at = data.createdAt ?? data.created_at;
  if (data.updatedAt !== undefined || data.updated_at !== undefined) row.updated_at = data.updatedAt ?? data.updated_at;
  return row;
}



// ── POST /certificates/bulk ──────────────────────────────────────────────────
router.post("/certificates/bulk", requireAuth, bulkCertificateRateLimiter, async (req, res): Promise<void> => {
  const parsed = BulkCreateCertificatesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { records } = parsed.data;
  if (records.length > 200) {
    res.status(400).json({ error: `Batch size too large (${records.length}). Maximum is 200 records per request.` });
    return;
  }

  const isRecertification = (req.body as any).mode === "recertification" || (req.body as any).isRecertification === true;
  const results: any[] = [];
  const errors: any[] = [];
  let succeeded = 0;
  let failed = 0;
  const seenInBatch = new Set<string>();

  // ── Pre-allocate serials per category to prevent collisions ──
  const year = new Date().getFullYear();
  const categoryCounts: Record<string, number> = {};
  const categorySerialStart: Record<string, number> = {};
  const categorySerialUsed: Record<string, number> = {};

  // Count how many new serials needed per category (skip those with explicit membership numbers)
  for (const record of records) {
    const membershipNumber = record.membershipNumber?.trim();
    if (!membershipNumber || !/\d+$/.test(membershipNumber)) {
      const cat = record.membershipCategory;
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    }
  }

  // Reserve serial ranges atomically per category
  for (const [cat, count] of Object.entries(categoryCounts)) {
    try {
      const firstSerial = await getNextSerialBatch(cat, year, count);
      categorySerialStart[cat] = firstSerial;
      categorySerialUsed[cat] = 0;
    } catch (err: any) {
      logger.error({ err, cat, count }, "Failed to pre-allocate serial batch");
      // Fall back to one-by-one allocation
      categorySerialStart[cat] = -1;
    }
  }

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    try {
      const cleanName = record.fullName.trim().replace(/\s+/g, " ");
      const dedupeKey = `${cleanName.toLowerCase()}::${record.membershipCategory.trim().toLowerCase()}`;

      // 1. In-batch duplicate check
      if (seenInBatch.has(dedupeKey)) {
        throw new Error(`Duplicate entry in file: "${cleanName}" appears multiple times under category "${record.membershipCategory}"`);
      }
      seenInBatch.add(dedupeKey);

      // 2. Database duplicate check
      const { data: dbMatches, error: dbMatchError } = await supabase
        .from("certificates")
        .select("id, full_name, membership_number, membership_category, verification_code")
        .ilike("full_name", cleanName)
        .eq("membership_category", record.membershipCategory)
        .neq("status", "revoked");

      let existingCertId: string | null = null;
      if (dbMatchError) {
        logger.warn({ dbMatchError }, "Warning during database duplicate check in bulk");
      } else if (dbMatches && dbMatches.length > 0) {
        const match = dbMatches[0];
        if (isRecertification) {
          existingCertId = match.id;
          logger.info({ name: cleanName, existingId: match.id }, "Recertifying existing member certificate in bulk");
        } else {
          throw new Error(`Duplicate in database: Active certificate already exists for "${match.full_name}" under "${match.membership_category}" (Membership No: ${match.membership_number})`);
        }
      }

      let serial: number;
      let membershipNumber = record.membershipNumber?.trim();

      if (membershipNumber && /\d+$/.test(membershipNumber)) {
        const numMatch = membershipNumber.match(/(\d+)$/);
        serial = numMatch ? parseInt(numMatch[1], 10) : await getNextSerial(record.membershipCategory, year);
      } else {
        // Use pre-allocated serial from the batch reservation
        const cat = record.membershipCategory;
        if (categorySerialStart[cat] >= 0) {
          serial = categorySerialStart[cat] + categorySerialUsed[cat];
          categorySerialUsed[cat]++;
        } else {
          serial = await getNextSerial(cat, year);
        }
        membershipNumber = generateMembershipNumber(record.membershipCategory, year, serial);
      }

      const verificationCode = generateVerificationCode(record.membershipCategory, year, serial);
      const verificationUrl = generateVerificationUrl(verificationCode);
      const issueDate = record.issueDate ?? new Date().toISOString().split("T")[0];
      const expiryDate = record.expiryDate ?? null;
      const cohort = computeCohort(issueDate);

      const rawPhoto = (record as any).photoUrl ?? (record as any).googleDriveUrl ?? (record as any).passportPhotoUrl ?? (record as any).photo ?? (record as any).image ?? null;
      const photoUrl = rawPhoto ? await processAndStorePhoto(rawPhoto, `fellow_${verificationCode}`) : null;

      const pdfBytes = await generateCertificatePdf({
        fullName: record.fullName,
        membershipNumber,
        membershipCategory: record.membershipCategory,
        issueDate,
        expiryDate: expiryDate ?? null,
        verificationCode,
        verificationUrl,
        photoUrl,
      });

      const pdfFilename = `${verificationCode}.pdf`;

      const { error: uploadError } = await supabase.storage
        .from("certificates")
        .upload(pdfFilename, pdfBytes, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (uploadError) {
        throw new Error(`Storage upload failed: ${uploadError.message}`);
      }

      const pdfUrl = `/api/certificates/pdf/${pdfFilename}`;

      let returnedRow: any = null;
      const nowIso = new Date().toISOString();
      if (existingCertId) {
        const { data: updatedRows, error: updateError } = await supabase
          .from("certificates")
          .update(mapCertToDbRow({
            fullName: record.fullName,
            membershipNumber,
            membershipCategory: record.membershipCategory,
            admissionDate: record.admissionDate ?? null,
            issueDate,
            expiryDate: expiryDate ?? null,
            verificationCode,
            verificationUrl,
            pdfUrl,
            photoUrl,
            email: record.email ?? null,
            emailSent: false,
            cohort,
            status: "active",
            updatedAt: nowIso,
          }))
          .eq("id", existingCertId)
          .select();

        if (updateError) throw updateError;
        returnedRow = updatedRows && updatedRows[0];
      } else {
        const { data: insertedRows, error: insertError } = await supabase
          .from("certificates")
          .insert(mapCertToDbRow({
            fullName: record.fullName,
            membershipNumber,
            membershipCategory: record.membershipCategory,
            admissionDate: record.admissionDate ?? null,
            issueDate,
            expiryDate: expiryDate ?? null,
            verificationCode,
            verificationUrl,
            pdfUrl,
            photoUrl,
            email: record.email ?? null,
            emailSent: false,
            cohort,
            status: "active",
            createdAt: nowIso,
            updatedAt: nowIso,
          }))
          .select();

        if (insertError) throw insertError;
        returnedRow = insertedRows && insertedRows[0];
      }

      if (returnedRow) {
        const dbRow = returnedRow;
        if (photoUrl) {
          cachedPhotoStore[verificationCode] = photoUrl;
          if (dbRow.id) cachedPhotoStore[dbRow.id] = photoUrl;
          savePhotoMapping(verificationCode, photoUrl);
        }
        results.push(mapDbRowToCert(dbRow));
        succeeded++;

        // Send differentiated email in background (skip if already sent unless forced)
        if (record.email && !dbRow.email_sent) {
          sendCertificateEmail({
            fullName: record.fullName,
            email: record.email,
            membershipNumber,
            membershipCategory: record.membershipCategory,
            issueDate,
            admissionDate: record.admissionDate ?? null,
            pdfBytes,
            verificationUrl,
            isRecertification: isRecertification && !!existingCertId,
          }).then(sent => {
            if (sent && dbRow.id) {
              supabase.from("certificates").update({ email_sent: true, email_sent_at: new Date().toISOString() }).eq("id", dbRow.id).then();
            }
          }).catch(err => {
            logger.error({ err, email: record.email }, "Background bulk certificate email failed");
          });
        }
      } else {
        throw new Error("No record returned after insert");
      }
    } catch (err: any) {
      logger.error({ err, record }, "Bulk item generation failed");
      errors.push({ index: i, error: err.message ?? "Unknown error", record });
      failed++;
    }
  }

  res.status(201).json({ succeeded, failed, total: records.length, certificates: results, errors });
});

// ── GET /certificates ────────────────────────────────────────────────────────
router.get("/certificates", requireAuth, async (req, res): Promise<void> => {
  const params = ListCertificatesQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const { search, status, page = 1, limit = 20 } = params.data;
  const offset = (page - 1) * limit;

  try {
    let query = supabase.from("certificates").select("*", { count: "exact" });
    
    if (search) {
      const cleanSearch = `%${search}%`;
      query = query.or(`full_name.ilike.${cleanSearch},membership_number.ilike.${cleanSearch},verification_code.ilike.${cleanSearch}`);
    }
    
    if (status) {
      query = query.eq("status", status);
    }

    const category = req.query.category as string | undefined;
    if (category && category !== "all") {
      query = query.eq("membership_category", category);
    }

    const cohort = req.query.cohort as string | undefined;
    if (cohort && cohort !== "all") {
      query = query.eq("cohort", cohort);
    }

    const sortBy = (req.query.sortBy as string) || "recent";
    const sortOrder = (req.query.sortOrder as string) === "asc" ? true : false;

    if (sortBy === "issue_date") {
      query = query.order("issue_date", { ascending: sortOrder, nullsFirst: false });
    } else if (sortBy === "full_name") {
      query = query.order("full_name", { ascending: sortOrder });
    } else if (sortBy === "membership_number") {
      query = query.order("membership_number", { ascending: sortOrder });
    } else {
      // Default: "recent" - newly generated / updated at the top!
      query = query
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false, nullsFirst: false });
    }

    const { data: rows, count, error } = await query
      .range(offset, offset + limit - 1);

    if (error) throw error;

    res.json({
      certificates: (rows ?? []).map(mapDbRowToCert),
      total: count ?? 0,
      page,
      limit,
    });
  } catch (err: any) {
    logger.error({ err }, "Error listing certificates");
    res.status(500).json({ error: err.message || "Failed to list certificates" });
  }
});

// ── POST /certificates ───────────────────────────────────────────────────────
router.post("/certificates", requireAuth, writeRateLimiter, async (req, res): Promise<void> => {
  const parsed = CreateCertificateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const year = new Date().getFullYear();

  try {
    const serial = await getNextSerial(data.membershipCategory, year);
    const verificationCode = generateVerificationCode(data.membershipCategory, year, serial);
    const verificationUrl = generateVerificationUrl(verificationCode);
    const issueDate = data.issueDate ?? new Date().toISOString().split("T")[0];
    const expiryDate = data.expiryDate ?? null;
    const cleanFullName = data.fullName.trim().replace(/\s+/g, " ");
    const cleanMembershipNumber = data.membershipNumber?.trim() || generateMembershipNumber(data.membershipCategory, year, serial);
    const membershipNumber = cleanMembershipNumber;

    // Support photoUrl from body - compress to kilobytes and store in Supabase storage bucket
    const rawPhoto = (data as any).photoUrl ?? (data as any).googleDriveUrl ?? (data as any).passportPhotoUrl ?? null;
    const photoUrl = rawPhoto ? await processAndStorePhoto(rawPhoto, `fellow_${verificationCode}`) : null;

    // Check for duplicate membership number
    const { data: existingRows, error: checkError } = await supabase
      .from("certificates")
      .select("id")
      .eq("membership_number", membershipNumber);

    if (checkError) throw checkError;

    if (existingRows && existingRows.length > 0) {
      res.status(409).json({ error: `A certificate with membership number "${membershipNumber}" already exists.` });
      return;
    }

    // Check for duplicate name + membership category (unless overridden by admin)
    const allowDuplicateName = Boolean(req.body?.allowDuplicateName);
    if (!allowDuplicateName) {
      const cleanName = cleanFullName;
      const { data: duplicateNameCerts, error: nameCheckError } = await supabase
        .from("certificates")
        .select("id, full_name, membership_number, membership_category, status")
        .ilike("full_name", cleanName)
        .eq("membership_category", data.membershipCategory)
        .neq("status", "revoked");

      if (nameCheckError) throw nameCheckError;

      if (duplicateNameCerts && duplicateNameCerts.length > 0) {
        const existing = duplicateNameCerts[0];
        res.status(409).json({
          error: `An active certificate already exists for "${existing.full_name}" under category "${existing.membership_category}" (Membership No: ${existing.membership_number}).`,
          existingCertificate: existing,
          code: "DUPLICATE_NAME_CATEGORY",
        });
        return;
      }
    }

    // Generate PDF with the 4 new templates
    let pdfUrl: string | null = null;
    let pdfBytes: Uint8Array | null = null;
    try {
      pdfBytes = await generateCertificatePdf({
        fullName: cleanFullName,
        membershipNumber,
        membershipCategory: data.membershipCategory,
        issueDate,
        expiryDate: expiryDate ?? null,
        verificationCode,
        verificationUrl,
        photoUrl,
      });
      const pdfFilename = `${verificationCode}.pdf`;

      const { error: uploadError } = await supabase.storage
        .from("certificates")
        .upload(pdfFilename, pdfBytes, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (uploadError) throw uploadError;

      pdfUrl = `/api/certificates/pdf/${pdfFilename}`;
    } catch (err) {
      logger.error({ err }, "Failed to generate or upload PDF");
    }

    const nowIso = new Date().toISOString();
    const { data: insertedRows, error: insertError } = await supabase
      .from("certificates")
      .insert(mapCertToDbRow({
        fullName: cleanFullName,
        membershipNumber,
        membershipCategory: data.membershipCategory,
        admissionDate: data.admissionDate ?? null,
        issueDate,
        expiryDate: expiryDate ?? null,
        verificationCode,
        verificationUrl,
        pdfUrl,
        photoUrl,
        email: data.email ?? null,
        emailSent: false,
        cohort: computeCohort(issueDate),
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      }))
      .select();

    if (insertError) throw insertError;

    if (insertedRows && insertedRows.length > 0) {
      const dbRow = insertedRows[0];
      
      if (photoUrl) {
        cachedPhotoStore[verificationCode] = photoUrl;
        savePhotoMapping(verificationCode, photoUrl);
      }

      // Send differentiated priority email
      if (data.email && pdfBytes) {
        sendCertificateEmail({
          fullName: data.fullName,
          email: data.email,
          membershipNumber,
          membershipCategory: data.membershipCategory,
          issueDate,
          admissionDate: data.admissionDate ?? null,
          pdfBytes,
          verificationUrl,
        }).then(async (sent) => {
          if (sent && dbRow.id) {
            await supabase.from("certificates").update({ email_sent: true, email_sent_at: new Date().toISOString() }).eq("id", dbRow.id);
          }
        }).catch(err => {
          logger.error({ err, email: data.email }, "Background certificate email failed");
        });
      }
      
      res.status(201).json(mapDbRowToCert(dbRow));
    } else {
      res.status(500).json({ error: "Failed to save certificate record" });
    }
  } catch (err: any) {
    logger.error({ err }, "Error creating certificate");
    res.status(500).json({ error: err.message || "Failed to create certificate" });
  }
});

// ── POST /certificates/bulk-revoke ───────────────────────────────────────────
router.post("/certificates/bulk-revoke", requireAuth, async (req, res): Promise<void> => {
  const parsed = BulkRevokeCertificatesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { ids } = parsed.data;
  let succeededCount = 0;
  let failedCount = 0;
  const failures: any[] = [];

  for (const id of ids) {
    try {
      const { data: cert, error: fetchError } = await supabase
        .from("certificates")
        .select("id, status, verification_code")
        .eq("id", id)
        .single();

      if (fetchError || !cert) {
        throw new Error("Certificate not found");
      }

      if (cert.status !== "revoked") {
        const pdfFilename = `${cert.verification_code}.pdf`;
        await supabase.storage.from("certificates").remove([pdfFilename]);

        const { error: updateError } = await supabase
          .from("certificates")
          .update({ status: "revoked", pdf_url: null })
          .eq("id", id);

        if (updateError) throw updateError;
      }
      succeededCount++;
    } catch (err: any) {
      logger.error({ err, id }, "Failed to bulk revoke certificate");
      failures.push({ id, error: err.message || "Failed to revoke" });
      failedCount++;
    }
  }

  res.json({
    success: true,
    succeededCount,
    failedCount,
    failures,
  });
});

// ── POST /certificates/bulk-delete ───────────────────────────────────────────
router.post("/certificates/bulk-delete", requireAuth, async (req, res): Promise<void> => {
  const parsed = BulkDeleteCertificatesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { ids } = parsed.data;
  let succeededCount = 0;
  let failedCount = 0;
  const failures: any[] = [];

  for (const id of ids) {
    try {
      const { data: cert, error: fetchError } = await supabase
        .from("certificates")
        .select("id, status, verification_code")
        .eq("id", id)
        .single();

      if (fetchError || !cert) {
        throw new Error("Certificate not found");
      }

      if (cert.status !== "revoked") {
        throw new Error(`Only revoked certificates can be deleted. Certificate is currently ${cert.status}`);
      }

      const pdfFilename = `${cert.verification_code}.pdf`;
      await supabase.storage.from("certificates").remove([pdfFilename]);

      const { error: deleteDbError } = await supabase
        .from("certificates")
        .delete()
        .eq("id", id);

      if (deleteDbError) throw deleteDbError;

      succeededCount++;
    } catch (err: any) {
      logger.error({ err, id }, "Failed to bulk delete certificate");
      failures.push({ id, error: err.message || "Failed to delete" });
      failedCount++;
    }
  }

  res.json({
    success: true,
    succeededCount,
    failedCount,
    failures,
  });
});

// ── POST /certificates/:id/send-email ─────────────────────────────────────────
router.post("/certificates/:id/send-email", requireAuth, async (req, res): Promise<void> => {
  const params = GetCertificateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", params.data.id);

    if (error) throw error;
    if (!rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = mapDbRowToCert(rows[0]);
    const targetEmail = req.body?.email ? String(req.body.email).trim().toLowerCase() : cert.email;
    if (!targetEmail) {
      res.status(400).json({ error: "No email address registered for this certificate. Please provide an email address." });
      return;
    }

    // Email deduplication guard: stop email from sending if it has been sent before
    const force = req.body?.force === true;
    if (cert.emailSent && !force) {
      res.status(409).json({
        error: `Email has already been sent to ${cert.email}. Pass force: true in request body to resend.`,
        alreadySent: true,
        emailSentAt: cert.emailSentAt,
      });
      return;
    }

    if (req.body?.email && (!cert.email || cert.email !== targetEmail)) {
      await supabase.from("certificates").update({ email: targetEmail }).eq("id", cert.id);
    }

    const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
    const pdfBytes = await generateCertificatePdf({
      fullName: cert.fullName,
      membershipCategory: cert.membershipCategory,
      membershipNumber: cert.membershipNumber,
      issueDate: cert.issueDate,
      expiryDate: cert.expiryDate,
      verificationCode: cert.verificationCode,
      verificationUrl: cert.verificationUrl,
      photoUrl: photoUrl || undefined,
    });

    const isUpdated = req.body?.isUpdated === true;
    const isRecertification = req.body?.isRecertification === true;

    const sent = await sendCertificateEmail({
      fullName: cert.fullName,
      email: targetEmail,
      membershipNumber: cert.membershipNumber,
      membershipCategory: cert.membershipCategory,
      issueDate: cert.issueDate,
      admissionDate: cert.admissionDate,
      pdfBytes,
      verificationUrl: cert.verificationUrl,
      isRecertification,
      isUpdated,
    });

    if (sent) {
      await supabase
        .from("certificates")
        .update({ email_sent: true, email_sent_at: new Date().toISOString() })
        .eq("id", cert.id);
    }

    res.json({
      success: true,
      sent,
      message: sent
        ? `Official certificate email dispatched to ${targetEmail}.`
        : `Email delivery attempt failed. Check SMTP settings.`,
    });
  } catch (err: any) {
    logger.error({ err, id: params.data.id }, "Failed to send certificate email");
    res.status(500).json({ error: err.message || "Failed to send email" });
  }
});

// ── POST /certificates/bulk-send-emails ───────────────────────────────────────
router.post("/certificates/bulk-send-emails", requireAuth, bulkEmailRateLimiter, async (req, res): Promise<void> => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ error: "ids must be a non-empty array of certificate IDs" });
    return;
  }

  const force = req.body?.force === true;
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  const errors: any[] = [];

  for (const id of ids) {
    try {
      const { data: rows, error } = await supabase
        .from("certificates")
        .select("*")
        .eq("id", id);

      if (error || !rows || rows.length === 0) {
        throw new Error("Certificate not found");
      }

      const cert = mapDbRowToCert(rows[0]);
      if (!cert.email) {
        throw new Error("No email registered for certificate");
      }

      // Email deduplication guard
      if (cert.emailSent && !force) {
        skipped++;
        continue;
      }

      const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
      const pdfBytes = await generateCertificatePdf({
        fullName: cert.fullName,
        membershipCategory: cert.membershipCategory,
        membershipNumber: cert.membershipNumber,
        issueDate: cert.issueDate,
        expiryDate: cert.expiryDate,
        verificationCode: cert.verificationCode,
        verificationUrl: cert.verificationUrl,
        photoUrl: photoUrl || undefined,
      });

      const isUpdated = req.body?.isUpdated === true;
      const isRecertification = req.body?.isRecertification === true;

      const sent = await sendCertificateEmail({
        fullName: cert.fullName,
        email: cert.email,
        membershipNumber: cert.membershipNumber,
        membershipCategory: cert.membershipCategory,
        issueDate: cert.issueDate,
        admissionDate: cert.admissionDate,
        pdfBytes,
        verificationUrl: cert.verificationUrl,
        isRecertification,
        isUpdated,
      });

      if (sent) {
        await supabase
          .from("certificates")
          .update({ email_sent: true, email_sent_at: new Date().toISOString() })
          .eq("id", cert.id);
        succeeded++;
      } else {
        failed++;
        errors.push({ id, error: "SMTP delivery returned false" });
      }
    } catch (err: any) {
      failed++;
      errors.push({ id, error: err.message || "Email send failed" });
    }
  }

  res.json({
    success: true,
    succeeded,
    failed,
    skipped,
    total: ids.length,
    errors,
  });
});

// ── GET /certificates/stats (Cached for ultra-fast Dashboard load) ───────────
let statsCache: { data: any; timestamp: number } | null = null;
const STATS_CACHE_TTL = 15 * 1000; // 15 seconds

export function invalidateStatsCache() {
  statsCache = null;
}

router.get("/certificates/stats", requireAuth, async (req, res): Promise<void> => {
  const now = Date.now();
  if (statsCache && now - statsCache.timestamp < STATS_CACHE_TTL) {
    res.json(statsCache.data);
    return;
  }

  try {
    const { data: allCerts, error } = await supabase
      .from("certificates")
      .select("id, full_name, membership_number, membership_category, status, issue_date, created_at, cohort")
      .order("created_at", { ascending: false });

    if (error) throw error;

    const certs = allCerts || [];
    const total = certs.length;
    const active = certs.filter(c => c.status === "active").length;
    const revoked = certs.filter(c => c.status === "revoked").length;
    const expired = certs.filter(c => c.status === "expired").length;

    // Group count by category
    const categoryCountMap: Record<string, number> = {};
    for (const c of certs) {
      const cat = c.membership_category || "Full Member";
      categoryCountMap[cat] = (categoryCountMap[cat] || 0) + 1;
    }
    const byCategory = Object.entries(categoryCountMap).map(([category, count]) => ({
      category,
      count,
    }));

    // Group count by cohort
    const cohortCountMap: Record<string, { total: number; active: number }> = {};
    for (const c of certs) {
      const coh = c.cohort || computeCohort(c.issue_date);
      if (!cohortCountMap[coh]) cohortCountMap[coh] = { total: 0, active: 0 };
      cohortCountMap[coh].total++;
      if (c.status === "active") cohortCountMap[coh].active++;
    }
    const byCohort = Object.entries(cohortCountMap)
      .map(([cohort, counts]) => ({ cohort, ...counts }))
      .sort((a, b) => b.cohort.localeCompare(a.cohort));

    // Recent 5 certificates
    const recentCertificates = certs.slice(0, 5).map(c => ({
      id: c.id,
      fullName: c.full_name,
      membershipNumber: c.membership_number,
      membershipCategory: c.membership_category,
      status: c.status,
      issueDate: c.issue_date,
    }));

    const result = {
      total,
      active,
      revoked,
      expired,
      recentCertificates,
      byCategory,
      byCohort,
    };

    statsCache = { data: result, timestamp: now };
    res.json(result);
  } catch (err: any) {
    logger.error({ err }, "Error fetching certificate stats");
    res.status(500).json({ error: err.message || "Failed to fetch certificate statistics" });
  }
});

// ── GET /certificates/max-serial ─────────────────────────────────────────────
// Used by the frontend auto-allocate to know where numbering should start
router.get("/certificates/max-serial", requireAuth, async (req, res): Promise<void> => {
  try {
    const category = req.query.category as string;
    const year = parseInt(req.query.year as string, 10) || new Date().getFullYear();

    if (!category) {
      res.status(400).json({ error: "category query param is required" });
      return;
    }

    const maxSerial = await getCurrentMaxSerial(category, year);
    res.json({ category, year, maxSerial, nextSerial: maxSerial + 1 });
  } catch (err: any) {
    logger.error({ err }, "Error fetching max serial");
    res.status(500).json({ error: err.message || "Failed to fetch max serial" });
  }
});

// ── POST /certificates/check-duplicates ──────────────────────────────────────
// Pre-generation check: given a list of {fullName, membershipCategory}, returns which ones already exist in DB
router.post("/certificates/check-duplicates", requireAuth, async (req, res): Promise<void> => {
  try {
    const { records } = req.body;
    if (!Array.isArray(records) || records.length === 0) {
      res.status(400).json({ error: "records array is required" });
      return;
    }

    const duplicates: any[] = [];
    const clean: any[] = [];

    for (let i = 0; i < records.length; i++) {
      const { fullName, membershipCategory } = records[i];
      if (!fullName) { clean.push({ index: i, ...records[i] }); continue; }

      const cleanName = fullName.trim().replace(/\s+/g, " ");
      const { data: matches, error } = await supabase
        .from("certificates")
        .select("id, full_name, membership_number, membership_category, status, verification_code")
        .ilike("full_name", cleanName)
        .eq("membership_category", membershipCategory || "Full Member")
        .neq("status", "revoked")
        .limit(5);

      if (!error && matches && matches.length > 0) {
        duplicates.push({
          index: i,
          fullName: cleanName,
          membershipCategory,
          existingCertificates: matches.map(m => ({
            id: m.id,
            fullName: m.full_name,
            membershipNumber: m.membership_number,
            category: m.membership_category,
            status: m.status,
            verificationCode: m.verification_code,
          })),
        });
      } else {
        clean.push({ index: i, fullName: cleanName, membershipCategory });
      }
    }

    res.json({
      total: records.length,
      duplicateCount: duplicates.length,
      cleanCount: clean.length,
      duplicates,
    });
  } catch (err: any) {
    logger.error({ err }, "Error checking duplicates");
    res.status(500).json({ error: err.message || "Failed to check duplicates" });
  }
});

// ── GET /certificates/find-duplicates ────────────────────────────────────────
// Scans the entire certificates table and returns members who have >1 active certificate
router.get("/certificates/find-duplicates", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: allCerts, error } = await supabase
      .from("certificates")
      .select("id, full_name, membership_number, membership_category, status, verification_code, issue_date, created_at, email_sent")
      .neq("status", "revoked")
      .order("created_at", { ascending: false });

    if (error) throw error;

    // Group by normalized full_name
    const groups = new Map<string, any[]>();
    for (const cert of (allCerts || [])) {
      const key = cert.full_name.trim().toLowerCase().replace(/\s+/g, " ");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(cert);
    }

    // Filter to only groups with >1 certificate
    const duplicateGroups: any[] = [];
    for (const [normalizedName, certs] of groups) {
      if (certs.length > 1) {
        duplicateGroups.push({
          normalizedName,
          count: certs.length,
          certificates: certs.map(c => ({
            id: c.id,
            fullName: c.full_name,
            membershipNumber: c.membership_number,
            category: c.membership_category,
            verificationCode: c.verification_code,
            status: c.status,
            issueDate: c.issue_date,
            createdAt: c.created_at,
            emailSent: c.email_sent ?? false,
          })),
          // The latest certificate (first in the sorted list) is the recommended one to keep
          recommendedKeepId: certs[0].id,
        });
      }
    }

    res.json({
      totalDuplicateGroups: duplicateGroups.length,
      totalAffectedCertificates: duplicateGroups.reduce((sum, g) => sum + g.count, 0),
      groups: duplicateGroups,
    });
  } catch (err: any) {
    logger.error({ err }, "Error finding duplicates");
    res.status(500).json({ error: err.message || "Failed to find duplicates" });
  }
});

// ── POST /certificates/resolve-duplicates ────────────────────────────────────
// Takes a list of {keepId, revokeIds[]} and revokes the older duplicates, then re-sends the kept cert with supersedes message
router.post("/certificates/resolve-duplicates", requireAuth, async (req, res): Promise<void> => {
  try {
    const { resolutions } = req.body;
    if (!Array.isArray(resolutions) || resolutions.length === 0) {
      res.status(400).json({ error: "resolutions array is required. Each item: { keepId, revokeIds: [] }" });
      return;
    }

    let revokedCount = 0;
    let resendCount = 0;
    const errors: any[] = [];

    for (const resolution of resolutions) {
      const { keepId, revokeIds } = resolution;
      if (!keepId || !Array.isArray(revokeIds)) continue;

      // Revoke the older certificates
      for (const revokeId of revokeIds) {
        try {
          const { data: cert } = await supabase.from("certificates").select("verification_code").eq("id", revokeId).single();
          if (cert) {
            const pdfFilename = `${cert.verification_code}.pdf`;
            await supabase.storage.from("certificates").remove([pdfFilename]);
          }
          await supabase.from("certificates").update({ status: "revoked", pdf_url: null }).eq("id", revokeId);
          revokedCount++;
        } catch (err: any) {
          errors.push({ revokeId, error: err.message });
        }
      }

      // Re-send the kept certificate with supersedes message
      try {
        const { data: keptRows } = await supabase.from("certificates").select("*").eq("id", keepId);
        if (keptRows && keptRows.length > 0) {
          const cert = mapDbRowToCert(keptRows[0]);
          if (cert.email) {
            const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
            const pdfBytes = await generateCertificatePdf({
              fullName: cert.fullName,
              membershipNumber: cert.membershipNumber,
              membershipCategory: cert.membershipCategory,
              issueDate: cert.issueDate,
              expiryDate: cert.expiryDate,
              verificationCode: cert.verificationCode,
              verificationUrl: cert.verificationUrl,
              photoUrl,
            });

            const sent = await sendCertificateEmail({
              fullName: cert.fullName,
              email: cert.email,
              membershipNumber: cert.membershipNumber,
              membershipCategory: cert.membershipCategory,
              issueDate: cert.issueDate,
              admissionDate: cert.admissionDate,
              pdfBytes,
              verificationUrl: cert.verificationUrl,
              isRecertification: true,
            });

            if (sent) {
              await supabase.from("certificates").update({ email_sent: true, email_sent_at: new Date().toISOString() }).eq("id", keepId);
              resendCount++;
            }
          }
        }
      } catch (err: any) {
        errors.push({ keepId, error: err.message });
      }
    }

    res.json({
      success: true,
      revokedCount,
      resendCount,
      errors,
    });
  } catch (err: any) {
    logger.error({ err }, "Error resolving duplicates");
    res.status(500).json({ error: err.message || "Failed to resolve duplicates" });
  }
});

// ── GET /certificates/cohorts ────────────────────────────────────────────────
// Lists all distinct cohort values with member counts
router.get("/certificates/cohorts", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: allCerts, error } = await supabase
      .from("certificates")
      .select("cohort, status")
      .neq("status", "revoked");

    if (error) throw error;

    const cohortMap = new Map<string, { total: number; active: number }>();
    for (const cert of (allCerts || [])) {
      const cohort = cert.cohort || "Uncategorized";
      if (!cohortMap.has(cohort)) cohortMap.set(cohort, { total: 0, active: 0 });
      const entry = cohortMap.get(cohort)!;
      entry.total++;
      if (cert.status === "active") entry.active++;
    }

    const cohorts = Array.from(cohortMap.entries())
      .map(([name, counts]) => ({ name, ...counts }))
      .sort((a, b) => b.name.localeCompare(a.name));

    res.json({ cohorts, totalCohorts: cohorts.length });
  } catch (err: any) {
    logger.error({ err }, "Error fetching cohorts");
    res.status(500).json({ error: err.message || "Failed to fetch cohorts" });
  }
});

// ── GET /certificates/:id ────────────────────────────────────────────────────
router.get("/certificates/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetCertificateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", params.data.id);

    if (error) throw error;

    if (!rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    res.json(mapDbRowToCert(rows[0]));
  } catch (err: any) {
    logger.error({ err }, "Error fetching certificate");
    res.status(500).json({ error: err.message || "Failed to fetch certificate" });
  }
});

// ── PATCH /certificates/:id ──────────────────────────────────────────────────
router.patch("/certificates/:id", requireAuth, async (req, res): Promise<void> => {
  const params = UpdateCertificateParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  try {
    // 1. Fetch current certificate data
    const { data: currentRows, error: getError } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", params.data.id);

    if (getError || !currentRows || currentRows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const currentCert = currentRows[0];
    const body = req.body;

    const fullName = body.fullName ?? currentCert.full_name;
    const membershipNumber = body.membershipNumber ?? currentCert.membership_number;
    const membershipCategory = body.membershipCategory ?? currentCert.membership_category;
    const admissionDate = body.admissionDate !== undefined ? body.admissionDate : currentCert.admission_date;
    const issueDate = body.issueDate ?? currentCert.issue_date;
    const expiryDate = body.expiryDate !== undefined ? body.expiryDate : currentCert.expiry_date;
    const email = body.email !== undefined ? body.email : currentCert.email;
    const rawPhoto = body.photoUrl !== undefined ? body.photoUrl : currentCert.photo_url;
    const photoUrl = rawPhoto ? transformGoogleDriveUrl(rawPhoto) : null;

    // Check membershipNumber duplicate if modified
    if (membershipNumber !== currentCert.membership_number) {
      const { data: dupRows, error: dupError } = await supabase
        .from("certificates")
        .select("id")
        .eq("membership_number", membershipNumber)
        .neq("id", params.data.id);

      if (!dupError && dupRows && dupRows.length > 0) {
        res.status(409).json({ error: "Another certificate already uses this membership number." });
        return;
      }
    }

    // Check duplicate name + category if modified
    if (fullName !== currentCert.full_name || membershipCategory !== currentCert.membership_category) {
      const cleanName = fullName.trim().replace(/\s+/g, " ");
      const { data: nameDups, error: nameDupError } = await supabase
        .from("certificates")
        .select("id, full_name, membership_number, membership_category")
        .ilike("full_name", cleanName)
        .eq("membership_category", membershipCategory)
        .neq("id", params.data.id)
        .neq("status", "revoked");

      if (!nameDupError && nameDups && nameDups.length > 0) {
        const existing = nameDups[0];
        res.status(409).json({
          error: `Another active certificate already exists for "${existing.full_name}" under category "${existing.membership_category}" (Membership No: ${existing.membership_number}).`,
          code: "DUPLICATE_NAME_CATEGORY",
        });
        return;
      }
    }

    // Determine verification code and url - synchronize if category or membershipNumber was modified
    let verificationCode = currentCert.verification_code;
    let verificationUrl = currentCert.verification_url;
    if (membershipCategory !== currentCert.membership_category || membershipNumber !== currentCert.membership_number) {
      const serialMatch = membershipNumber.match(/(\d+)$/);
      const parsedYearMatch = membershipNumber.match(/\/(\d{4})\//) || (currentCert.issue_date || "").match(/^(\d{4})/);
      const certYear = parsedYearMatch ? parseInt(parsedYearMatch[1], 10) : new Date().getFullYear();
      if (serialMatch) {
        const serialNum = parseInt(serialMatch[1], 10);
        verificationCode = generateVerificationCode(membershipCategory, certYear, serialNum);
        verificationUrl = generateVerificationUrl(verificationCode);
      }
    }

    // 2. Automatically regenerate PDF with updated details
    let pdfUrl = currentCert.pdf_url;
    try {
      const pdfBytes = await generateCertificatePdf({
        fullName,
        membershipNumber,
        membershipCategory,
        issueDate,
        expiryDate: expiryDate ?? null,
        verificationCode,
        verificationUrl,
        photoUrl,
      });

      const pdfFilename = `${verificationCode}.pdf`;
      const { error: uploadError } = await supabase.storage
        .from("certificates")
        .upload(pdfFilename, pdfBytes, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (!uploadError) {
        pdfUrl = `/api/certificates/pdf/${pdfFilename}`;
      }
    } catch (pdfErr) {
      logger.error({ pdfErr }, "Failed to regenerate PDF on certificate update");
    }

    // 3. Update database record
    const updatePayload = mapCertToDbRow({
      fullName,
      membershipNumber,
      membershipCategory,
      admissionDate,
      issueDate,
      expiryDate,
      email,
      photoUrl,
      pdfUrl,
      verificationCode,
      verificationUrl,
      updatedAt: new Date().toISOString(),
    });

    const { data: updatedRows, error: updateError } = await supabase
      .from("certificates")
      .update(updatePayload)
      .eq("id", params.data.id)
      .select();

    if (updateError) throw updateError;

    if (photoUrl) {
      cachedPhotoStore[currentCert.verification_code] = photoUrl;
      cachedPhotoStore[params.data.id] = photoUrl;
      savePhotoMapping(currentCert.verification_code, photoUrl);
    }

    res.json(mapDbRowToCert(updatedRows[0]));
  } catch (err: any) {
    logger.error({ err }, "Error updating certificate");
    res.status(500).json({ error: err.message || "Failed to update certificate" });
  }
});

// ── POST /certificates/:id/regenerate ────────────────────────────────────────
router.post("/certificates/:id/regenerate", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: rows, error: getError } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (getError || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = rows[0];
    const rawPhoto = cachedPhotoStore[cert.verification_code] || cachedPhotoStore[cert.id] || cert.photo_url;
    const photoUrl = rawPhoto ? transformGoogleDriveUrl(rawPhoto) : null;

    const pdfBytes = await generateCertificatePdf({
      fullName: cert.full_name,
      membershipNumber: cert.membership_number,
      membershipCategory: cert.membership_category,
      issueDate: cert.issue_date,
      expiryDate: cert.expiry_date ?? null,
      verificationCode: cert.verification_code,
      verificationUrl: cert.verification_url,
      photoUrl,
    });

    const pdfFilename = `${cert.verification_code}.pdf`;
    const { error: uploadError } = await supabase.storage
      .from("certificates")
      .upload(pdfFilename, pdfBytes, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) throw uploadError;

    const pdfUrl = `/api/certificates/pdf/${pdfFilename}`;
    await supabase.from("certificates").update({ pdf_url: pdfUrl, updated_at: new Date().toISOString() }).eq("id", cert.id);

    res.json({ success: true, pdfUrl, message: "Certificate PDF regenerated successfully with latest template" });
  } catch (err: any) {
    logger.error({ err }, "Failed to force regenerate PDF");
    res.status(500).json({ error: err.message || "Failed to regenerate PDF" });
  }
});

// ── POST /certificates/bulk-regenerate ───────────────────────────────────────
router.post("/certificates/bulk-regenerate", requireAuth, bulkCertificateRateLimiter, async (req, res): Promise<void> => {
  try {
    const { ids, category, status } = req.body || {};

    let query = supabase.from("certificates").select("*");

    if (Array.isArray(ids) && ids.length > 0) {
      query = query.in("id", ids);
    } else {
      if (category && category !== "all") {
        query = query.eq("membership_category", category);
      }
      if (status && status !== "all") {
        query = query.eq("status", status);
      } else {
        query = query.eq("status", "active");
      }
    }

    const { data: rows, error } = await query;

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "No matching certificates found for regeneration", total: 0, succeededCount: 0, failedCount: 0 });
      return;
    }

    let succeededCount = 0;
    let failedCount = 0;
    const failures: any[] = [];
    const results: any[] = [];

    for (const cert of rows) {
      try {
        const rawPhoto = cachedPhotoStore[cert.verification_code] || cachedPhotoStore[cert.id] || cert.photo_url;
        const photoUrl = rawPhoto ? transformGoogleDriveUrl(rawPhoto) : null;
        const targetVerificationUrl = cert.verification_url || generateVerificationUrl(cert.verification_code);

        const pdfBytes = await generateCertificatePdf({
          fullName: cert.full_name,
          membershipNumber: cert.membership_number,
          membershipCategory: cert.membership_category,
          issueDate: cert.issue_date,
          expiryDate: cert.expiry_date ?? null,
          verificationCode: cert.verification_code,
          verificationUrl: targetVerificationUrl,
          photoUrl,
        });

        const pdfFilename = `${cert.verification_code}.pdf`;
        const { error: uploadError } = await supabase.storage
          .from("certificates")
          .upload(pdfFilename, pdfBytes, {
            contentType: "application/pdf",
            upsert: true,
          });

        if (uploadError) throw uploadError;

        const pdfUrl = `/api/certificates/pdf/${pdfFilename}`;
        await supabase.from("certificates").update({ pdf_url: pdfUrl, updated_at: new Date().toISOString() }).eq("id", cert.id);

        succeededCount++;
        results.push({
          id: cert.id,
          fullName: cert.full_name,
          verificationCode: cert.verification_code,
          pdfUrl,
        });
      } catch (err: any) {
        logger.error({ err, id: cert.id, name: cert.full_name }, "Failed to regenerate certificate in bulk");
        failedCount++;
        failures.push({
          id: cert.id,
          fullName: cert.full_name,
          error: err.message || "Regeneration failed",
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
      message: `Successfully regenerated ${succeededCount} of ${rows.length} certificates.`,
    });
  } catch (err: any) {
    logger.error({ err }, "Bulk regenerate handler error");
    res.status(500).json({ error: err.message || "Failed to process bulk regeneration" });
  }
});

// ── POST /certificates/:id/revoke ────────────────────────────────────────────
router.post("/certificates/:id/revoke", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: certRows, error: getError } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (getError || !certRows || certRows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = certRows[0];
    const pdfFilename = `${cert.verification_code}.pdf`;
    await supabase.storage.from("certificates").remove([pdfFilename]);

    const { data: rows, error: updateError } = await supabase
      .from("certificates")
      .update({ status: "revoked", pdf_url: null })
      .eq("id", req.params.id)
      .select();

    if (updateError) throw updateError;

    res.json(mapDbRowToCert(rows[0]));
  } catch (err: any) {
    logger.error({ err }, "Error revoking certificate");
    res.status(500).json({ error: err.message || "Failed to revoke certificate" });
  }
});

// ── DELETE /certificates/:id ─────────────────────────────────────────────────
router.delete("/certificates/:id", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: certRows, error: getError } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (getError || !certRows || certRows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = certRows[0];
    if (cert.status !== "revoked") {
      res.status(400).json({ error: `Only revoked certificates can be deleted. Certificate is currently ${cert.status}` });
      return;
    }
    const pdfFilename = `${cert.verification_code}.pdf`;
    await supabase.storage.from("certificates").remove([pdfFilename]);

    const { error: deleteDbError } = await supabase
      .from("certificates")
      .delete()
      .eq("id", req.params.id);

    if (deleteDbError) throw deleteDbError;

    res.json({ success: true });
  } catch (err: any) {
    logger.error({ err }, "Error deleting certificate");
    res.status(500).json({ error: err.message || "Failed to delete certificate" });
  }
});

// ── GET /certificates/:id/download ───────────────────────────────────────────
router.get("/certificates/:id/download", async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = mapDbRowToCert(rows[0]);

    if (cert.status === "revoked") {
      res.status(403).json({ error: "Cannot download a revoked certificate." });
      return;
    }

    if (!cert.pdfUrl) {
      const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
      const pdfBytes = await generateCertificatePdf({
        fullName: cert.fullName,
        membershipNumber: cert.membershipNumber,
        membershipCategory: cert.membershipCategory,
        issueDate: cert.issueDate,
        expiryDate: cert.expiryDate,
        verificationCode: cert.verificationCode,
        verificationUrl: cert.verificationUrl,
        photoUrl,
      });

      const pdfFilename = `${cert.verificationCode}.pdf`;
      await supabase.storage
        .from("certificates")
        .upload(pdfFilename, pdfBytes, { contentType: "application/pdf", upsert: true });

      const pdfUrl = `/api/certificates/pdf/${pdfFilename}`;
      await supabase.from("certificates").update({ pdf_url: pdfUrl }).eq("id", cert.id);
      res.json({ url: pdfUrl });
      return;
    }

    res.json({ url: cert.pdfUrl });
  } catch (err: any) {
    logger.error({ err }, "Error downloading certificate");
    res.status(500).json({ error: err.message || "Failed to download certificate" });
  }
});

// ── GET /certificates/pdf/:filename ──────────────────────────────────────────
router.get("/certificates/pdf/:filename", pdfDownloadRateLimiter, async (req, res): Promise<void> => {
  const filename = req.params.filename as string;
  if (!filename || !/^[\w\-]+\.pdf$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  const verificationCode = filename.replace(/\.pdf$/, "");

  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("verification_code", verificationCode);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = mapDbRowToCert(rows[0]);

    if (cert.status === "revoked") {
      res.status(403).json({ error: "This certificate has been revoked." });
      return;
    }

    // Try downloading existing PDF from Supabase Storage
    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("certificates")
      .download(filename);

    if (!downloadError && fileBlob) {
      const buffer = Buffer.from(await fileBlob.arrayBuffer());
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="SPSP_Certificate_${cert.membershipNumber.replace(/\//g, "_")}.pdf"`);
      res.setHeader("Content-Length", buffer.length);
      res.send(buffer);
      return;
    }

    // Regenerate on the fly if missing from storage
    const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
    const pdfBytes = await generateCertificatePdf({
      fullName: cert.fullName,
      membershipNumber: cert.membershipNumber,
      membershipCategory: cert.membershipCategory,
      issueDate: cert.issueDate,
      expiryDate: cert.expiryDate,
      verificationCode: cert.verificationCode,
      verificationUrl: cert.verificationUrl,
      photoUrl,
    });

    await supabase.storage.from("certificates").upload(filename, pdfBytes, { contentType: "application/pdf", upsert: true });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="SPSP_Certificate_${cert.membershipNumber.replace(/\//g, "_")}.pdf"`);
    res.setHeader("Content-Length", pdfBytes.length);
    res.send(Buffer.from(pdfBytes));
  } catch (err: any) {
    logger.error({ err, filename }, "Error serving certificate PDF");
    res.status(500).json({ error: err.message || "Failed to serve PDF" });
  }
});

// ── GET /certificates/photo/:code ────────────────────────────────────────────
router.get("/certificates/photo/:code", async (req, res): Promise<void> => {
  const code = req.params.code as string;
  if (!code) {
    res.status(400).json({ error: "Invalid photo identifier" });
    return;
  }

  const rawPhoto = cachedPhotoStore[code];
  if (!rawPhoto) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  if (rawPhoto.startsWith("data:")) {
    const matches = rawPhoto.match(/^data:([A-Za-z0-9\-+\/]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      const contentType = matches[1];
      const buffer = Buffer.from(matches[2], "base64");
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(buffer);
      return;
    }
  }

  res.redirect(rawPhoto);
});

// ── POST /certificates/:id/email & /send-email ──────────────────────────────
const handleCertificateEmailDispatch = async (req: any, res: any): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = mapDbRowToCert(rows[0]);
    const force = req.body?.force === true;

    // Email deduplication: skip if already sent, unless force=true
    if (cert.emailSent && !force) {
      res.json({
        success: true,
        alreadySent: true,
        message: `Certificate email was already sent to ${cert.email}. Use force=true to re-send.`,
        email: cert.email,
      });
      return;
    }

    const targetEmail = (req.body?.email ? String(req.body.email).trim() : null) || cert.email;

    if (!targetEmail || !targetEmail.includes("@")) {
      res.status(400).json({ error: "No valid email address found for this member" });
      return;
    }

    // If an updated email was provided in request body, save it to DB
    if (req.body?.email && req.body.email.trim() !== cert.email) {
      await supabase
        .from("certificates")
        .update({ email: targetEmail })
        .eq("id", req.params.id);
    }

    const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
    const pdfBytes = await generateCertificatePdf({
      fullName: cert.fullName,
      membershipNumber: cert.membershipNumber,
      membershipCategory: cert.membershipCategory,
      issueDate: cert.issueDate,
      expiryDate: cert.expiryDate,
      verificationCode: cert.verificationCode,
      verificationUrl: cert.verificationUrl,
      photoUrl,
    });

    const isUpdated = req.body?.isUpdated === true;
    const isRecertification = req.body?.isRecertification === true;

    const sent = await sendCertificateEmail({
      fullName: cert.fullName,
      email: targetEmail,
      membershipNumber: cert.membershipNumber,
      membershipCategory: cert.membershipCategory,
      issueDate: cert.issueDate,
      admissionDate: cert.admissionDate,
      pdfBytes,
      verificationUrl: cert.verificationUrl,
      isRecertification,
      isUpdated,
    });

    if (sent) {
      // Mark email as sent
      await supabase
        .from("certificates")
        .update({ email_sent: true, email_sent_at: new Date().toISOString() })
        .eq("id", req.params.id);
      res.json({ success: true, message: `Official certificate email transmitted to ${targetEmail}`, email: targetEmail });
    } else {
      res.status(500).json({ error: "Failed to send email. Check SMTP settings." });
    }
  } catch (err: any) {
    logger.error({ err }, "Error sending certificate email");
    res.status(500).json({ error: err.message || "Failed to trigger email" });
  }
};

router.post("/certificates/:id/email", requireAuth, handleCertificateEmailDispatch);
router.post("/certificates/:id/send-email", requireAuth, handleCertificateEmailDispatch);

// ── POST /certificates/:id/notify-hardcopy ──────────────────────────────────
router.post("/certificates/:id/notify-hardcopy", requireAuth, async (req, res): Promise<void> => {
  try {
    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .eq("id", req.params.id);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "Certificate not found" });
      return;
    }

    const cert = mapDbRowToCert(rows[0]);
    const targetEmail = (req.body?.email ? String(req.body.email).trim() : null) || cert.email;

    if (!targetEmail || !targetEmail.includes("@")) {
      res.status(400).json({ error: "No valid email address found for this member" });
      return;
    }

    const sent = await sendHardcopyNotificationEmail({
      fullName: cert.fullName,
      email: targetEmail,
      membershipNumber: cert.membershipNumber,
      membershipCategory: cert.membershipCategory,
      verificationUrl: cert.verificationUrl,
    });

    if (sent) {
      res.json({ success: true, message: `Hard copy order link emailed to ${targetEmail}` });
    } else {
      res.status(500).json({ error: "Failed to send hard copy notification email. Check SMTP settings." });
    }
  } catch (err: any) {
    logger.error({ err }, "Error sending certificate hardcopy notification email");
    res.status(500).json({ error: err.message || "Failed to notify member" });
  }
});

// ── POST /certificates/bulk-email (Batch Email Dispatch) ──────────────────────
router.post("/certificates/bulk-email", requireAuth, bulkEmailRateLimiter, async (req, res): Promise<void> => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: "No certificate IDs provided for bulk email dispatch" });
      return;
    }

    const { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .in("id", ids);

    if (error || !rows || rows.length === 0) {
      res.status(404).json({ error: "No matching certificates found" });
      return;
    }

    const force = req.body?.force === true;
    const sentMembers: string[] = [];
    const skippedMembers: string[] = [];
    const alreadySent: string[] = [];

    // Process asynchronously in background
    (async () => {
      for (const row of rows) {
        const cert = mapDbRowToCert(row);
        if (!cert.email || !cert.email.includes("@")) {
          skippedMembers.push(cert.fullName);
          continue;
        }

        // Email deduplication: skip if already sent, unless force=true
        if (cert.emailSent && !force) {
          alreadySent.push(`${cert.fullName} (${cert.email})`);
          continue;
        }

        try {
          const photoUrl = cert.photoUrl ? transformGoogleDriveUrl(cert.photoUrl) : null;
          const pdfBytes = await generateCertificatePdf({
            fullName: cert.fullName,
            membershipNumber: cert.membershipNumber,
            membershipCategory: cert.membershipCategory,
            issueDate: cert.issueDate,
            expiryDate: cert.expiryDate,
            verificationCode: cert.verificationCode,
            verificationUrl: cert.verificationUrl,
            photoUrl,
          });

          const isUpdated = req.body?.isUpdated === true;
          const isRecertification = req.body?.isRecertification === true;

          const sent = await sendCertificateEmail({
            fullName: cert.fullName,
            email: cert.email,
            membershipNumber: cert.membershipNumber,
            membershipCategory: cert.membershipCategory,
            issueDate: cert.issueDate,
            admissionDate: cert.admissionDate,
            pdfBytes,
            verificationUrl: cert.verificationUrl,
            isRecertification,
            isUpdated,
          });

          if (sent) {
            await supabase.from("certificates").update({ email_sent: true, email_sent_at: new Date().toISOString() }).eq("id", cert.id);
            sentMembers.push(`${cert.fullName} (${cert.email})`);
          }
        } catch (itemErr) {
          logger.error({ itemErr, certId: cert.id, email: cert.email }, "Bulk email dispatch item failed");
        }
      }
      logger.info({ sentCount: sentMembers.length, skippedCount: skippedMembers.length, alreadySent: alreadySent.length }, "Bulk certificate email batch finished");
    })();

    res.json({
      success: true,
      message: `Initiated email dispatch for ${rows.filter(r => r.email).length} members with email addresses on file.`,
      totalSelected: rows.length,
      withEmail: rows.filter(r => r.email).length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in bulk email dispatch");
    res.status(500).json({ error: err.message || "Failed to process bulk email dispatch" });
  }
});

export default router;
