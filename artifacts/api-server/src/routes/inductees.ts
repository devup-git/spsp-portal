import { Router, type IRouter } from "express";
import { randomUUID } from "crypto";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import {
  transformGoogleDriveUrl,
  generateVerificationCode,
  generateVerificationUrl,
  generateMembershipNumber,
  generateCertificatePdf,
  computeCohort,
} from "../lib/certGen";
import { getNextSerial } from "../lib/serial";
import {
  getAppBaseUrl,
  sendCertificateEmail,
  sendHardcopyNotificationEmail,
  sendSubmissionEditLinkEmail,
} from "../lib/email";
import { invalidateStatsCache } from "./certificates";
import {
  getInducteeSubmissions,
  getInducteeById,
  getInducteeByEditToken,
  findActiveInducteeByEmail,
  createInducteeSubmission,
  updateInducteeSubmission,
  deleteInducteeSubmission,
  createHardcopyOrder,
  savePhotoMapping,
  type InducteeSubmission,
} from "../lib/dataStore";
import { processAndStorePhoto } from "../lib/photoStorage";
import { quotePostgrestValue } from "../lib/supabaseQuery";

const router: IRouter = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toPublicInducteeView(sub: InducteeSubmission) {
  return {
    id: sub.id,
    fullName: sub.fullName,
    email: sub.email,
    phone: sub.phone,
    membershipCategory: sub.membershipCategory,
    photoUrl: sub.photoUrl,
    cohort: sub.cohort,
    status: sub.status,
    wantsHardCopy: sub.wantsHardCopy,
    deliveryAddress: sub.deliveryAddress,
    city: sub.city,
    state: sub.state,
    deliveryNotes: sub.deliveryNotes,
    editToken: sub.editToken,
    submittedAt: sub.submittedAt,
    updatedAt: sub.updatedAt,
  };
}

async function findCertificateForInductee(
  inductee: InducteeSubmission,
): Promise<{ verificationUrl: string; membershipNumber: string } | null> {
  let verificationUrl = "";
  let membershipNumber = inductee.membershipNumber || "";

  if (inductee.certificateId) {
    const { data: cert } = await supabase
      .from("certificates")
      .select("verification_url, verification_code, membership_number")
      .eq("id", inductee.certificateId)
      .maybeSingle();
    if (cert) {
      verificationUrl = cert.verification_url || generateVerificationUrl(cert.verification_code);
      membershipNumber = cert.membership_number || membershipNumber;
    }
  }

  if (!verificationUrl) {
    const { data: certRows } = await supabase
      .from("certificates")
      .select("verification_url, verification_code, membership_number")
      .or(
        `email.eq.${quotePostgrestValue(inductee.email)},full_name.eq.${quotePostgrestValue(inductee.fullName)}`,
      )
      .limit(1);

    if (certRows && certRows.length > 0) {
      verificationUrl = certRows[0].verification_url || generateVerificationUrl(certRows[0].verification_code);
      membershipNumber = certRows[0].membership_number || membershipNumber;
    }
  }

  if (!verificationUrl) return null;
  return { verificationUrl, membershipNumber };
}

function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-]+/g, "")
    .replace(/\-\-+/g, "-");
}

// ─────────────────────────────────────────────────────────────────────────────
// INDUCTEES ONBOARDING WORKFLOW ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────────

// POST /inductees/register — Public Registration Form
router.post("/inductees/register", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const {
      fullName,
      email,
      phone,
      membershipCategory,
      photoUrl,
      cohort,
      wantsHardCopy,
      deliveryAddress,
      city,
      state,
      deliveryNotes,
    } = req.body;

    if (!fullName || !email || !membershipCategory) {
      res.status(400).json({ error: "Full Name, Email, and Membership Category are required." });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingByEmail = await findActiveInducteeByEmail(normalizedEmail);
    if (existingByEmail) {
      res.status(409).json({
        error:
          "An inductee registration with this email address already exists. Duplicate submissions are not permitted—please edit your existing registration instead.",
        code: "DUPLICATE_SUBMISSION",
        canResendEditLink: true,
      });
      return;
    }

    // Process photo to kilobytes and store in Supabase storage before DB insertion
    const processedPhotoUrl = photoUrl
      ? await processAndStorePhoto(photoUrl, `inductee_${slugify(fullName)}`)
      : null;

    const newSubmission = await createInducteeSubmission({
      fullName: fullName.trim(),
      email: normalizedEmail,
      phone: phone ? phone.trim() : null,
      membershipCategory,
      photoUrl: processedPhotoUrl,
      cohort: cohort ? cohort.trim() : "2026 National Induction",
      status: "pending",
      adminNotes: null,
      certificateId: null,
      membershipNumber: null,
      wantsHardCopy: Boolean(wantsHardCopy),
      deliveryAddress: deliveryAddress ? deliveryAddress.trim() : null,
      city: city ? city.trim() : null,
      state: state ? state.trim() : null,
      deliveryNotes: deliveryNotes ? deliveryNotes.trim() : null,
    });

    logger.info(
      { id: newSubmission.id, fullName: newSubmission.fullName, email: newSubmission.email, wantsHardCopy: newSubmission.wantsHardCopy },
      "New inductee registration submitted"
    );

    res.status(201).json({
      success: true,
      message: "Your induction application has been received and is pending Secretariat review.",
      editToken: newSubmission.editToken,
      submission: toPublicInducteeView(newSubmission),
    });
  } catch (err: any) {
    logger.error({ err }, "Error submitting inductee registration");
    res.status(500).json({ error: err.message || "Failed to submit registration" });
  }
});

// GET /inductees/submission/:token — Load Own Inductee Registration for Edit Mode
router.get("/inductees/submission/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getInducteeByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Inductee registration not found for this edit link" });
      return;
    }
    res.json({ submission: toPublicInducteeView(existing) });
  } catch (err: any) {
    logger.error({ err }, "Error loading inductee registration by edit token");
    res.status(500).json({ error: err.message || "Failed to load registration" });
  }
});

// PATCH /inductees/submission/:token — Edit Existing Inductee Registration Only
router.patch("/inductees/submission/:token", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getInducteeByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Inductee registration not found for this edit link" });
      return;
    }
    if (existing.status === "approved") {
      res.status(409).json({ error: "This induction registration has already been approved and can no longer be edited." });
      return;
    }

    const {
      fullName,
      email,
      phone,
      membershipCategory,
      photoUrl,
      cohort,
      wantsHardCopy,
      deliveryAddress,
      city,
      state,
      deliveryNotes,
    } = req.body;

    if (email !== undefined) {
      const normalizedEmail = String(email).trim().toLowerCase();
      if (!normalizedEmail || !normalizedEmail.includes("@")) {
        res.status(400).json({ error: "A valid email address is required." });
        return;
      }
      if (normalizedEmail !== existing.email) {
        const clash = await findActiveInducteeByEmail(normalizedEmail);
        if (clash && clash.id !== existing.id) {
          res.status(409).json({
            error: "Another active inductee registration already uses that email address.",
            code: "DUPLICATE_SUBMISSION",
          });
          return;
        }
      }
    }

    let nextPhotoUrl = existing.photoUrl;
    if (typeof photoUrl === "string" && photoUrl.trim()) {
      if (photoUrl.startsWith("data:") || photoUrl.trim() !== existing.photoUrl) {
        nextPhotoUrl = await processAndStorePhoto(photoUrl.trim(), `inductee_${slugify(fullName || existing.fullName)}`);
      }
    }

    const updates: Partial<InducteeSubmission> = {
      ...(typeof fullName === "string" && fullName.trim() ? { fullName: fullName.trim() } : {}),
      ...(typeof email === "string" && email.trim() ? { email: email.trim().toLowerCase() } : {}),
      ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
      ...(typeof membershipCategory === "string" && membershipCategory.trim()
        ? { membershipCategory: membershipCategory.trim() }
        : {}),
      ...(nextPhotoUrl !== existing.photoUrl ? { photoUrl: nextPhotoUrl } : {}),
      ...(typeof cohort === "string" && cohort.trim() ? { cohort: cohort.trim() } : {}),
      ...(wantsHardCopy !== undefined ? { wantsHardCopy: Boolean(wantsHardCopy) } : {}),
      ...(deliveryAddress !== undefined
        ? { deliveryAddress: deliveryAddress ? String(deliveryAddress).trim() : null }
        : {}),
      ...(city !== undefined ? { city: city ? String(city).trim() : null } : {}),
      ...(state !== undefined ? { state: state ? String(state).trim() : null } : {}),
      ...(deliveryNotes !== undefined ? { deliveryNotes: deliveryNotes ? String(deliveryNotes).trim() : null } : {}),
    };

    const updated = await updateInducteeSubmission(existing.id, updates);
    res.json({
      success: true,
      message: "Your existing induction registration has been updated.",
      submission: updated ? toPublicInducteeView(updated) : null,
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating inductee registration by edit token");
    res.status(500).json({ error: err.message || "Failed to update registration" });
  }
});

// POST /inductees/resend-edit-link — Email Private Edit Link for Active Registration
router.post("/inductees/resend-edit-link", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const existing = await findActiveInducteeByEmail(email);
    if (existing) {
      let editToken = existing.editToken;
      if (!editToken) {
        editToken = randomUUID();
        await updateInducteeSubmission(existing.id, { editToken });
      }
      const editUrl = `${getAppBaseUrl()}/inductees/register?edit=${editToken}`;
      await sendSubmissionEditLinkEmail({
        fullName: existing.fullName,
        email: existing.email,
        portalTitle: "Inductee Certificate Registration",
        editUrl,
        referenceLabel: existing.cohort,
      }).catch((err) => logger.error({ err }, "Failed to email inductee edit link"));
    }

    res.json({
      success: true,
      message:
        "If an active inductee registration exists for that email address, your private edit link has been sent to your inbox.",
    });
  } catch (err: any) {
    logger.error({ err }, "Error resending inductee edit link");
    res.status(500).json({ error: err.message || "Failed to process edit link request" });
  }
});

// GET /inductees — Admin listing
router.get("/inductees", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { status, cohort, search } = req.query;
    let submissions = await getInducteeSubmissions();

    if (status && status !== "all") {
      submissions = submissions.filter((s) => s.status === status);
    }
    if (cohort && cohort !== "all") {
      submissions = submissions.filter((s) => s.cohort === cohort);
    }
    if (search) {
      const q = String(search).toLowerCase();
      submissions = submissions.filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          (s.phone && s.phone.includes(q))
      );
    }

    res.json({
      submissions,
      total: submissions.length,
      pendingCount: submissions.filter((s) => s.status === "pending").length,
      approvedCount: submissions.filter((s) => s.status === "approved").length,
      declinedCount: submissions.filter((s) => s.status === "declined").length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching inductee submissions");
    res.status(500).json({ error: err.message || "Failed to fetch inductees" });
  }
});

// POST /inductees/:id/approve — Admin Approves Inductee
router.post("/inductees/:id/approve", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;
    const inductee = await getInducteeById(id);

    if (!inductee) {
      res.status(404).json({ error: "Inductee application not found" });
      return;
    }

    // Check if an active certificate already exists for this person & category
    const cleanName = inductee.fullName.trim().replace(/\s+/g, " ");
    const { data: existingCerts, error: certCheckError } = await supabase
      .from("certificates")
      .select("id, full_name, membership_number, membership_category")
      .ilike("full_name", cleanName)
      .eq("membership_category", inductee.membershipCategory)
      .neq("status", "revoked");

    if (certCheckError) throw certCheckError;

    if (existingCerts && existingCerts.length > 0) {
      const existing = existingCerts[0];
      res.status(409).json({
        error: `Cannot issue certificate: An active certificate already exists for "${existing.full_name}" under category "${existing.membership_category}" (Membership No: ${existing.membership_number}).`,
        existingCertificate: existing,
        code: "DUPLICATE_NAME_CATEGORY",
      });
      return;
    }

    const year = new Date().getFullYear();
    const issueDate = new Date().toISOString().split("T")[0];
    const nowIso = new Date().toISOString();

    // Process photo to kilobytes and store in Supabase storage if not already a cloud storage URL
    const photoUrl = inductee.photoUrl
      ? await processAndStorePhoto(inductee.photoUrl, `inductee_${slugify(inductee.fullName)}`)
      : null;

    let certRows: any[] | null = null;
    let verificationCode = "";
    let verificationUrl = "";
    let membershipNumber = "";
    let pdfUrl = "";
    let pdfBytes: Uint8Array | null = null;

    const maxAttempts = 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const serial = await getNextSerial(inductee.membershipCategory, year);
      verificationCode = generateVerificationCode(inductee.membershipCategory, year, serial);
      verificationUrl = generateVerificationUrl(verificationCode);
      membershipNumber = generateMembershipNumber(inductee.membershipCategory, year, serial);

      // Generate PDF certificate (Fellow and Full Member categories display photo top-right)
      pdfBytes = await generateCertificatePdf({
        fullName: inductee.fullName,
        membershipNumber,
        membershipCategory: inductee.membershipCategory,
        issueDate,
        expiryDate: null,
        verificationCode,
        verificationUrl,
        photoUrl,
      });

      const pdfFilename = `${verificationCode}.pdf`;
      pdfUrl = `/api/certificates/pdf/${pdfFilename}`;

      // Insert into certificates table
      const cohort = inductee.cohort || computeCohort(issueDate);
      const { data, error: insertError } = await supabase
        .from("certificates")
        .insert({
          full_name: inductee.fullName,
          membership_number: membershipNumber,
          membership_category: inductee.membershipCategory,
          admission_date: issueDate,
          issue_date: issueDate,
          expiry_date: null,
          verification_code: verificationCode,
          verification_url: verificationUrl,
          pdf_url: pdfUrl,
          photo_url: photoUrl,
          email: inductee.email,
          email_sent: false,
          cohort,
          status: "active",
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select();

      if (!insertError && data && data.length > 0) {
        certRows = data;
        break;
      }

      logger.warn(
        { insertError, attempt, membershipNumber },
        "Insert certificate encountered collision or error, retrying next serial"
      );

      if (attempt === maxAttempts - 1) {
        throw insertError;
      }
    }

    const cert = certRows?.[0];

    if (photoUrl) {
      savePhotoMapping(verificationCode, photoUrl);
    }

    // Update inductee record in database
    await updateInducteeSubmission(id, {
      status: "approved",
      certificateId: cert?.id || null,
      membershipNumber,
      adminNotes: "Approved and certificate issued",
    });

    // If inductee requested a framed hard copy, create an official dispatch order automatically
    if (inductee.wantsHardCopy && inductee.deliveryAddress) {
      try {
        await createHardcopyOrder({
          certificateId: cert?.id || null,
          verificationCode,
          membershipNumber,
          recipientName: inductee.fullName,
          category: inductee.membershipCategory,
          deliveryAddress: inductee.deliveryAddress,
          city: inductee.city || "N/A",
          state: inductee.state || "N/A",
          phone: inductee.phone || "",
          deliveryNotes: inductee.deliveryNotes || "Requested during Induction Registration",
          fee: 50000,
          paymentStatus: "paid", // Inductee registration fee includes hard copy fee
          dispatchStatus: "pending",
          courierName: null,
          trackingNumber: null,
        });
        logger.info({ inducteeId: id, recipientName: inductee.fullName }, "Hard copy order created for approved inductee");
      } catch (orderErr) {
        logger.error({ orderErr }, "Failed to auto-create hardcopy order on inductee approval");
      }
    }

    // Send High-Priority Email to inductee synchronously for serverless reliability
    let emailDelivered = false;
    if (pdfBytes && cert?.id) {
      try {
        emailDelivered = await sendCertificateEmail({
          fullName: inductee.fullName,
          email: inductee.email,
          membershipNumber,
          membershipCategory: inductee.membershipCategory,
          issueDate,
          admissionDate: issueDate,
          pdfBytes,
          verificationUrl,
          isNewInductee: true,
        });
        if (emailDelivered) {
          const sentAt = new Date().toISOString();
          await supabase
            .from("certificates")
            .update({ email_sent: true, email_sent_at: sentAt })
            .eq("id", cert.id);
          cert.email_sent = true;
          cert.email_sent_at = sentAt;
        }
      } catch (err) {
        logger.error({ err, email: inductee.email }, "Failed to send inductee approval email");
      }
    }

    invalidateStatsCache();

    // Generate direct single-transmission WhatsApp URL
    let whatsAppUrl: string | null = null;
    if (inductee.phone) {
      const cleanDigits = inductee.phone.replace(/[^0-9]/g, "");
      const normalizedPhone = cleanDigits.startsWith("0") ? `234${cleanDigits.slice(1)}` : cleanDigits;
      const waMsg = `🏛️ *SOCIETY FOR PEACE STUDIES AND PRACTICE (SPSP)*\n\nDear ${inductee.fullName},\n\nCongratulations! Your official SPSP membership certificate has been approved and issued.\n\n• Full Name: *${inductee.fullName}*\n• Membership Number: *${membershipNumber}*\n• Category: *${inductee.membershipCategory}*\n• Access & Verification Link: ${verificationUrl}\n\nYour digital certificate PDF has also been transmitted to your email (${inductee.email}).\n\n*National Secretariat*\nSociety for Peace Studies and Practice (SPSP)`;
      whatsAppUrl = `https://api.whatsapp.com/send?phone=${normalizedPhone}&text=${encodeURIComponent(waMsg)}`;
    }

    const memberSlug = slugify(cert.full_name);
    const mappedCert = {
      id: cert.id,
      fullName: cert.full_name,
      membershipNumber: cert.membership_number,
      membershipCategory: cert.membership_category,
      admissionDate: cert.admission_date ?? null,
      issueDate: cert.issue_date,
      expiryDate: cert.expiry_date ?? null,
      verificationCode: cert.verification_code,
      verificationUrl: cert.verification_url,
      memberSlug,
      vanityUrl: `/member/${memberSlug}`,
      pdfUrl: cert.pdf_url ?? null,
      photoUrl: cert.photo_url ?? photoUrl,
      email: cert.email ?? null,
      emailSent: Boolean(cert.email_sent),
      emailSentAt: cert.email_sent_at ?? null,
      cohort: cert.cohort ?? null,
      status: cert.status,
      createdAt: cert.created_at ? new Date(cert.created_at).toISOString() : null,
      updatedAt: cert.updated_at ? new Date(cert.updated_at).toISOString() : null,
    };

    res.json({
      success: true,
      emailSent: emailDelivered,
      message: emailDelivered
        ? `Inductee approved! Record moved to Certificate Registry (${membershipNumber}) and email transmitted to ${inductee.email}`
        : `Inductee approved and certificate issued (${membershipNumber}). Email delivery could not be confirmed automatically.`,
      certificate: mappedCert,
      whatsAppUrl,
      inductee,
    });
  } catch (err: any) {
    logger.error({ err }, "Error approving inductee");
    res.status(500).json({ error: err.message || "Failed to approve inductee" });
  }
});

// POST /inductees/:id/decline — Admin Declines Inductee
router.post("/inductees/:id/decline", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;
    const { reason } = req.body;

    const inductee = await updateInducteeSubmission(id, {
      status: "declined",
      adminNotes: reason || "Application declined by Secretariat review",
    });

    if (!inductee) {
      res.status(404).json({ error: "Inductee application not found" });
      return;
    }

    res.json({ success: true, message: "Inductee application marked as declined", inductee });
  } catch (err: any) {
    logger.error({ err }, "Error declining inductee");
    res.status(500).json({ error: err.message || "Failed to decline inductee" });
  }
});

// DELETE /inductees/:id — Admin Deletes Inductee Submission
router.delete("/inductees/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;

    const inductee = await getInducteeById(id);
    if (!inductee) {
      res.status(404).json({ error: "Inductee application not found" });
      return;
    }

    await deleteInducteeSubmission(id);

    logger.info({ id, fullName: inductee.fullName, status: inductee.status }, "Inductee submission deleted by admin");
    res.json({ success: true, message: "Inductee application deleted successfully" });
  } catch (err: any) {
    logger.error({ err }, "Error deleting inductee");
    res.status(500).json({ error: err.message || "Failed to delete inductee application" });
  }
});

// POST /inductees/:id/notify-hardcopy — Dispatch Hard Copy Order Link Email
router.post("/inductees/:id/notify-hardcopy", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;

    const inductee = await getInducteeById(id);
    if (!inductee) {
      res.status(404).json({ error: "Inductee application not found" });
      return;
    }

    if (!inductee.email || !inductee.email.includes("@")) {
      res.status(400).json({ error: "Inductee does not have a valid email registered" });
      return;
    }

    const resolvedCert = await findCertificateForInductee(inductee);
    if (!resolvedCert) {
      res.status(400).json({
        error: "This inductee does not have an approved certificate on the registry yet. Please approve their certificate first before dispatching the hardcopy order link.",
      });
      return;
    }
    const { verificationUrl, membershipNumber } = resolvedCert;

    const sent = await sendHardcopyNotificationEmail({
      fullName: inductee.fullName,
      email: inductee.email,
      membershipNumber: membershipNumber || "SPSP Registry Member",
      membershipCategory: inductee.membershipCategory,
      verificationUrl,
    });

    if (sent) {
      await updateInducteeSubmission(id, {
        adminNotes: `${inductee.adminNotes ? inductee.adminNotes + " | " : ""}Hardcopy order link notified on ${new Date().toLocaleDateString()}`,
      });
      res.json({
        success: true,
        message: `Hard copy order email sent successfully to ${inductee.email} with 1-click verification link!`,
      });
    } else {
      res.status(500).json({ error: "Failed to send hard copy notification email. Check email delivery configuration." });
    }
  } catch (err: any) {
    logger.error({ err }, "Error sending inductee hard copy notification");
    res.status(500).json({ error: err.message || "Failed to notify inductee" });
  }
});

// POST /inductees/notify-hardcopy-batch — Batch Dispatch to Hard Copy Candidates
router.post("/inductees/notify-hardcopy-batch", requireAdmin, async (req, res): Promise<void> => {
  try {
    const inductees = await getInducteeSubmissions();
    const notifyAllApproved = req.body?.notifyAllApproved === true;

    let targetInductees = inductees.filter(
      (ind) => ind.email && ind.email.includes("@") && (notifyAllApproved ? ind.status === "approved" : ind.wantsHardCopy)
    );

    if (targetInductees.length === 0 && !notifyAllApproved) {
      targetInductees = inductees.filter(
        (ind) => ind.email && ind.email.includes("@") && ind.status === "approved"
      );
    }

    if (targetInductees.length === 0) {
      res.json({ success: true, message: "No approved inductees with valid email found to notify.", sent: 0, total: 0 });
      return;
    }

    let sentCount = 0;
    let failedCount = 0;

    for (const inductee of targetInductees) {
      try {
        const resolvedCert = await findCertificateForInductee(inductee);
        if (!resolvedCert) {
          failedCount++;
          continue;
        }
        const { verificationUrl, membershipNumber } = resolvedCert;

        const sent = await sendHardcopyNotificationEmail({
          fullName: inductee.fullName,
          email: inductee.email,
          membershipNumber: membershipNumber || "SPSP Registry Member",
          membershipCategory: inductee.membershipCategory,
          verificationUrl,
        });

        if (sent) {
          sentCount++;
          await updateInducteeSubmission(inductee.id, {
            adminNotes: `${inductee.adminNotes ? inductee.adminNotes + " | " : ""}Hardcopy order link notified on ${new Date().toLocaleDateString()}`,
          });
        } else {
          failedCount++;
        }
      } catch (e) {
        logger.warn({ err: e, inducteeId: inductee.id }, "Error sending batch hard copy email to inductee");
        failedCount++;
      }
    }

    res.json({
      success: true,
      message: `Hard copy order notifications processed: ${sentCount} transmitted successfully, ${failedCount} skipped/failed out of ${targetInductees.length} candidates.`,
      sent: sentCount,
      failed: failedCount,
      total: targetInductees.length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error running batch hard copy notification");
    res.status(500).json({ error: err.message || "Failed to process batch hard copy notifications" });
  }
});

export default router;
