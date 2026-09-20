import nodemailer from "nodemailer";
import { logger } from "./logger";

// Dynamic Transporter creation
function getTransporter(): nodemailer.Transporter | null {
  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (host && user && pass && user.trim() !== "" && pass.trim() !== "") {
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // true for 465, false for 587/25
      auth: {
        user,
        pass,
      },
      tls: {
        rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== "false",
      },
    });
  }
  return null;
}

export interface SendEmailParams {
  fullName: string;
  email: string;
  membershipNumber: string;
  membershipCategory: string;
  issueDate: string;
  admissionDate?: string | null;
  pdfBytes: Uint8Array;
  verificationUrl: string;
  isNewInductee?: boolean;
  isRecertification?: boolean;
  isResend?: boolean;
  isUpdated?: boolean;
}

export async function sendCertificateEmail(params: SendEmailParams): Promise<boolean> {
  const {
    fullName,
    email,
    membershipNumber,
    membershipCategory,
    issueDate,
    admissionDate,
    pdfBytes,
    verificationUrl,
    isNewInductee,
    isRecertification,
    isResend,
    isUpdated,
  } = params;

  if (!email || !email.includes("@")) {
    logger.warn({ email, fullName }, "Invalid or missing email address. Skipping email delivery.");
    return false;
  }

  // Determine if member is:
  // 1. "new_inductee": newly approved registration undergoing induction welcome
  // 2. "established": older member undergoing national re-certification (year < 2026)
  // 3. "new_recertified": member inducted this year (2026) whose certificate is being re-issued/digitized
  // 4. "supersedes": member receiving updated cert that supersedes a previous one (or resent following title correction)
  let membershipYear = new Date().getFullYear();
  const numMatch = membershipNumber.match(/\/(\d{4})\//);
  if (numMatch && numMatch[1]) {
    membershipYear = parseInt(numMatch[1], 10);
  } else if (admissionDate) {
    membershipYear = new Date(admissionDate).getUTCFullYear();
  } else if (issueDate) {
    membershipYear = new Date(issueDate).getUTCFullYear();
  }

  type EmailVariant = "established" | "new_recertified" | "new_inductee" | "supersedes";
  let variant: EmailVariant;
  if (isUpdated) {
    variant = "supersedes";
  } else if (isNewInductee) {
    variant = "new_inductee";
  } else if (membershipYear < 2026) {
    variant = "established";
  } else {
    variant = "new_recertified";
  }

  let subject: string;
  let bannerTitle: string;
  let textBody: string;
  let htmlIntro: string;
  let htmlDetailsRows: string;
  let htmlClosing: string;

  if (variant === "supersedes") {
    subject = `IMPORTANT: Updated SPSP Membership Certificate & Secretariat Notice — ${fullName} (${membershipNumber})`;
    bannerTitle = "UPDATED MEMBERSHIP CERTIFICATE";

    textBody = `
Dear ${fullName},

We are writing from the National Secretariat of the Society for Peace Studies and Practice (SPSP) to inform you that your official SPSP membership certificate has been updated and re-issued.

══════════════════════════════════════════════════════════════════════════════
OFFICIAL SECRETARIAT DIRECTIVE: CERTIFICATE LETTERING & TITLE CONVENTION
══════════════════════════════════════════════════════════════════════════════
Please be formally notified that in accordance with statutory SPSP National Secretariat certificate regulations, all official Society for Peace Studies and Practice membership certificates are lettered strictly with legal names without personal honorifics, academic titles, or prefixes (e.g. Prof., Dr., Barr., Engr., Chief, Alhaji, Mr., Mrs., etc.).

This certificate has been revised and re-issued in accordance with this uniform national lettering convention, superseding any earlier version. Please disregard and safely dispose of any previous copies.

Your distinguished academic, traditional, and professional titles remain fully recognized and honored in all official SPSP Secretariat proceedings, conferences, and registries.
══════════════════════════════════════════════════════════════════════════════

Your updated details on the National Registry:
• Full Name: ${fullName}
• Category: ${membershipCategory}
• Verified Membership Number: ${membershipNumber}
• Certificate Issue Date: ${issueDate}

To view and verify your updated official certificate on the National Registry, please visit:
${verificationUrl}

---
Executive Framed Hard Copy Delivery:
If you would like a physical executive framed certificate dispatched to your home or office address via courier, you can order directly through the National Registry:
${verificationUrl}?hardcopy=true

If you have any questions or concerns regarding this update, please do not hesitate to contact the National Secretariat at info@spsp.org.ng.

We thank you for your continued dedication to peacebuilding, conflict resolution, and the ideals of SPSP.

John Tor Tsuwa, PhD, fspsp
Secretary General
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
    `.trim();

    htmlIntro = `
      <p style="font-size: 14px; color: #334155; margin-bottom: 18px; line-height: 1.5;">
        We are writing from the National Secretariat of the Society for Peace Studies and Practice (SPSP) to inform you that your official SPSP membership certificate has been updated and re-issued.
      </p>
      <div style="background-color: #fef3c7; border: 1px solid #f59e0b; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
        <p style="font-size: 13px; color: #92400e; margin: 0; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
          ⚠️ Official Secretariat Notice: Superseding Certificate
        </p>
        <p style="font-size: 13px; color: #92400e; margin: 8px 0 0 0; line-height: 1.5;">
          This updated certificate <strong>supersedes any previously issued certificate(s)</strong> bearing your name. Please disregard and safely dispose of any earlier versions you may have received.
        </p>
      </div>
      <div style="background-color: #eff6ff; border: 2px solid #3b82f6; border-radius: 8px; padding: 16px 18px; margin-bottom: 22px;">
        <p style="font-size: 13px; color: #1e3a8a; margin: 0 0 6px 0; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
          📜 Standard Secretariat Directive: Certificate Lettering &amp; Title Convention
        </p>
        <p style="font-size: 13px; color: #1e40af; margin: 0 0 8px 0; line-height: 1.5;">
          Please be formally notified that in accordance with statutory SPSP National Secretariat certificate regulations, all official Society for Peace Studies and Practice membership certificates are lettered strictly with legal names without personal honorifics, academic titles, or prefixes (e.g. Prof., Dr., Barr., Engr., Chief, Alhaji, Mr., Mrs., etc.).
        </p>
        <p style="font-size: 12px; color: #1e3a8a; margin: 0; line-height: 1.5;">
          This certificate conforms strictly to this uniform national standard. Your distinguished academic, traditional, and professional titles remain fully recognized and honored in all official SPSP Secretariat proceedings, conferences, and registries.
        </p>
      </div>
    `;

    htmlDetailsRows = `
      <tr>
        <td style="padding: 6px 0; color: #64748b; width: 40%;">Membership Number:</td>
        <td style="padding: 6px 0; font-weight: 700; color: #dc2626; font-family: monospace; font-size: 14px;">${membershipNumber}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Membership Category:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #071e50;">${membershipCategory}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Certificate Issue Date:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #334155;">${issueDate}</td>
      </tr>
    `;

    htmlClosing = `
      <div style="margin-top: 24px; padding: 14px 18px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; font-size: 12px; color: #475569;">
        <strong style="color: #071e50;">Executive Framed Hard Copy Certificate:</strong><br />
        If you would like a physical executive framed certificate dispatched to your home or office address via accredited courier across all 36 States &amp; FCT, you may submit your order directly:
        <div style="margin-top: 8px;">
          <a href="${verificationUrl}?hardcopy=true" target="_blank" style="color: #b45309; font-weight: 700; text-decoration: underline;">
            Order Framed Certificate Delivery &rarr;
          </a>
        </div>
      </div>
      <p style="font-size: 14px; color: #475569; margin-top: 24px;">
        If you have any questions or concerns regarding this update, please do not hesitate to contact the National Secretariat at <a href="mailto:info@spsp.org.ng" style="color: #071e50;">info@spsp.org.ng</a>.
      </p>
      <p style="font-size: 14px; color: #475569; margin-top: 12px;">
        We thank you for your continued dedication to peacebuilding, conflict resolution, and the ideals of SPSP.
      </p>
    `;
  } else if (variant === "established") {
    subject = `OFFICIAL NOTICE: SPSP Membership Verification & Re-Certification — ${fullName} (${membershipNumber})`;
    bannerTitle = "NATIONAL MEMBERSHIP RE-CERTIFICATION";

    textBody = `
Dear ${fullName},

Following the national membership verification and re-certification exercise by the Society for Peace Studies and Practice (SPSP), we are pleased to issue your updated official membership certificate and verified membership credentials.

Your details on the National Registry:
• Full Name: ${fullName}
• Category: ${membershipCategory}
• Verified Membership Number: ${membershipNumber}
• Initial Admission Year: ${membershipYear}

To view and verify your official certificate on the National Registry, please visit:
${verificationUrl}

---
Executive Framed Hard Copy Delivery:
To request an executive framed physical certificate dispatched to your home or office address via accredited courier, order directly through your verified registry link:
${verificationUrl}?hardcopy=true

Thank you for your sustained commitment to peacebuilding, conflict resolution, and the ideals of SPSP.

John Tor Tsuwa, PhD, fspsp
Secretary General
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
    `.trim();

    htmlIntro = `
      <p style="font-size: 14px; color: #334155; margin-bottom: 20px;">
        Following the national membership verification and re-certification exercise by the Society for Peace Studies and Practice (SPSP), we are pleased to issue your updated official membership certificate and verified membership credentials.
      </p>
    `;

    htmlDetailsRows = `
      <tr>
        <td style="padding: 6px 0; color: #64748b; width: 40%;">Membership Number:</td>
        <td style="padding: 6px 0; font-weight: 700; color: #dc2626; font-family: monospace; font-size: 14px;">${membershipNumber}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Membership Category:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #071e50;">${membershipCategory}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Initial Admission Year:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #334155;">${membershipYear}</td>
      </tr>
    `;

    htmlClosing = `
      <div style="margin-top: 24px; padding: 14px 18px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; font-size: 12px; color: #475569;">
        <strong style="color: #071e50;">Executive Framed Hard Copy Certificate:</strong><br />
        If you would like a physical executive framed certificate dispatched to your home or office address via accredited courier across all 36 States &amp; FCT, you may submit your order directly:
        <div style="margin-top: 8px;">
          <a href="${verificationUrl}?hardcopy=true" target="_blank" style="color: #b45309; font-weight: 700; text-decoration: underline;">
            Order Framed Certificate Delivery &rarr;
          </a>
        </div>
      </div>
      <p style="font-size: 14px; color: #475569; margin-top: 24px;">
        Thank you for your sustained commitment to peacebuilding, conflict resolution, and the ideals of SPSP.
      </p>
    `;
  } else if (variant === "new_recertified") {
    subject = `OFFICIAL NOTICE: Your Digitized SPSP Membership Certificate is Ready — ${fullName} (${membershipNumber})`;
    bannerTitle = "DIGITIZED MEMBERSHIP CERTIFICATE";

    textBody = `
Dear ${fullName},

We are pleased to inform you that your digitized official membership certificate has been processed and activated on the National Membership Registry of the Society for Peace Studies and Practice (SPSP).

Your details on the National Registry:
• Full Name: ${fullName}
• Category: ${membershipCategory}
• Membership Number: ${membershipNumber}
• Year of Induction: ${membershipYear}

To view and verify your official certificate on the National Registry, please visit:
${verificationUrl}

---
Executive Framed Hard Copy Delivery:
If you would like a physical executive framed certificate dispatched to your home or office address, you can order directly through the Registry:
${verificationUrl}?hardcopy=true

Thank you for your active commitment to peacebuilding and professional practice.

John Tor Tsuwa, PhD, fspsp
Secretary General
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
    `.trim();

    htmlIntro = `
      <p style="font-size: 14px; color: #334155; margin-bottom: 18px; line-height: 1.5;">
        We are pleased to inform you that your digitized official membership certificate has been processed and activated on the National Membership Registry of the Society for Peace Studies and Practice (SPSP).
      </p>
      <div style="background-color: #eff6ff; border: 1px solid #93c5fd; border-radius: 8px; padding: 14px 16px; margin-bottom: 20px;">
        <p style="font-size: 12px; color: #1e3a8a; margin: 0 0 4px 0; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
          📜 SPSP Statutory Lettering Policy
        </p>
        <p style="font-size: 12px; color: #1e40af; margin: 0; line-height: 1.5;">
          In accordance with statutory SPSP National Secretariat regulations, all official Society for Peace Studies and Practice membership certificates are inscribed strictly with legal names without personal honorifics or titles (e.g. Prof., Dr., Barr., Engr., Chief, Alhaji, etc.). Your distinguished titles remain fully honored in all official Society proceedings and registers.
        </p>
      </div>
    `;

    htmlDetailsRows = `
      <tr>
        <td style="padding: 6px 0; color: #64748b; width: 40%;">Membership Number:</td>
        <td style="padding: 6px 0; font-weight: 700; color: #dc2626; font-family: monospace; font-size: 14px;">${membershipNumber}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Membership Category:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #071e50;">${membershipCategory}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Year of Induction:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #334155;">${membershipYear}</td>
      </tr>
    `;

    htmlClosing = `
      <div style="margin-top: 24px; padding: 14px 18px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; font-size: 12px; color: #475569;">
        <strong style="color: #071e50;">Executive Framed Hard Copy Certificate:</strong><br />
        If you would like a physical executive framed certificate dispatched to your home or office address via accredited courier, you may submit your order directly:
        <div style="margin-top: 8px;">
          <a href="${verificationUrl}?hardcopy=true" target="_blank" style="color: #b45309; font-weight: 700; text-decoration: underline;">
            Order Framed Certificate Delivery &rarr;
          </a>
        </div>
      </div>
      <p style="font-size: 14px; color: #475569; margin-top: 24px;">
        Thank you for your active commitment to peacebuilding and professional practice.
      </p>
    `;
  } else {
    // variant === "new_inductee"
    subject = `OFFICIAL NOTICE: Welcome to SPSP — Official Membership Certificate & Number: ${membershipNumber}`;
    bannerTitle = "OFFICIAL MEMBERSHIP INDUCTION";

    textBody = `
Dear ${fullName},

On behalf of the National Executive Committee, Board of Trustees, and all members of the Society for Peace Studies and Practice (SPSP), we congratulate you on your official induction into the Society.

Your official induction record:
• Full Name: ${fullName}
• Category: ${membershipCategory}
• Membership Number: ${membershipNumber}
• Induction Date: ${issueDate}

To view and verify your official certificate on the National Registry, please visit:
${verificationUrl}

Welcome to the foremost peacebuilding professional body in Nigeria and Africa.

John Tor Tsuwa, PhD, fspsp
Secretary General
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
    `.trim();

    htmlIntro = `
      <p style="font-size: 14px; color: #334155; margin-bottom: 20px;">
        On behalf of the National Executive Committee, Board of Trustees, and all members of the Society for Peace Studies and Practice (SPSP), we congratulate you on your official induction into the Society.
      </p>
    `;

    htmlDetailsRows = `
      <tr>
        <td style="padding: 6px 0; color: #64748b; width: 40%;">Membership Number:</td>
        <td style="padding: 6px 0; font-weight: 700; color: #dc2626; font-family: monospace; font-size: 14px;">${membershipNumber}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Membership Category:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #071e50;">${membershipCategory}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; color: #64748b;">Induction Date:</td>
        <td style="padding: 6px 0; font-weight: 600; color: #334155;">${issueDate}</td>
      </tr>
    `;

    htmlClosing = `
      <p style="font-size: 14px; color: #475569; margin-top: 24px;">
        Welcome to the foremost peacebuilding professional body in Nigeria and Africa.
      </p>
    `;
  }

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; max-width: 620px; margin: 0 auto; line-height: 1.6; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #071e50 0%, #0d3b82 100%); padding: 28px 24px; text-align: center; color: white;">
        <div style="font-size: 13px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: ${variant === 'supersedes' ? '#ef4444' : '#f59e0b'}; margin-bottom: 6px;">
          ${bannerTitle}
        </div>
        <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">Society for Peace Studies and Practice</div>
        <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;">National Secretariat • Verification & Registry Division</div>
      </div>

      <!-- Content -->
      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; margin-top: 0;">Dear <strong>${fullName}</strong>,</p>

        ${htmlIntro}

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            ${htmlDetailsRows}
          </table>
        </div>

        <!-- CTA Button -->
        <div style="text-align: center; margin: 32px 0 24px 0;">
          <a href="${verificationUrl}" target="_blank" style="background: linear-gradient(135deg, #071e50 0%, #0d3b82 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; font-weight: 700; font-size: 15px; border-radius: 8px; display: inline-block; box-shadow: 0 4px 6px -1px rgba(7, 30, 80, 0.2);">
            View & Verify Official Certificate
          </a>
        </div>

        ${htmlClosing}

        <hr style="border: 0; border-top: 1px solid #f1f5f9; margin: 28px 0;" />

        <!-- Sign-off -->
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="vertical-align: top;">
              <p style="font-size: 15px; font-weight: 700; margin: 0; color: #071e50;">John Tor Tsuwa, PhD, fspsp</p>
              <p style="font-size: 13px; margin: 2px 0 0 0; color: #64748b;">Secretary General</p>
              <p style="font-size: 12px; color: #94a3b8; margin: 2px 0 0 0;">Society for Peace Studies and Practice (SPSP)</p>
            </td>
          </tr>
        </table>
      </div>

      <!-- Footer -->
      <div style="background-color: #f8fafc; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        This is an official priority digital transmission from the Society for Peace Studies and Practice (SPSP).<br />
        Website: <a href="https://spsp.org.ng" style="color: #64748b;">www.spsp.org.ng</a> | Email: <a href="mailto:info@spsp.org.ng" style="color: #64748b;">info@spsp.org.ng</a>
      </div>
    </div>
  `;

  const priorityHeaders = {
    "X-Priority": "1 (Highest)",
    "X-MSMail-Priority": "High",
    "Importance": "High",
    "Priority": "urgent",
  };

  const smtpFrom = process.env.SMTP_FROM || `"Society for Peace Studies and Practice (SPSP)" <certificates@spsp.org.ng>`;
  const transporter = getTransporter();

  if (!transporter) {
    // Mock Mode
    logger.info("======================================== MOCK HIGH-PRIORITY EMAIL ========================================");
    logger.info(`To: ${email}`);
    logger.info(`From: ${smtpFrom}`);
    logger.info(`Priority: TOP PRIORITY / HIGH IMPORTANCE`);
    logger.info(`Variant: ${variant}`);
    logger.info(`Subject: ${subject}`);
    logger.info(`Text Body:\n${textBody}`);
    logger.info(`PDF Attachment: SPSP_Certificate_${membershipNumber.replace(/\//g, "_")}.pdf (${pdfBytes.byteLength} bytes)`);
    logger.info("==========================================================================================================");
    return true;
  }

  try {
    const info = await transporter.sendMail({
      from: smtpFrom,
      to: email,
      subject: subject,
      text: textBody,
      html: htmlBody,
      headers: priorityHeaders,
      attachments: [
        {
          filename: `SPSP_Certificate_${membershipNumber.replace(/\//g, "_")}.pdf`,
          content: Buffer.from(pdfBytes),
        },
      ],
    });
    logger.info({ messageId: info.messageId, email, fullName, variant }, "Priority certificate email sent successfully");
    return true;
  } catch (err) {
    logger.error({ err, email, fullName, variant }, "Error sending priority certificate email");
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HARD COPY CERTIFICATE ORDER NOTIFICATION EMAIL
// ─────────────────────────────────────────────────────────────────────────────

export interface SendHardcopyNotificationParams {
  fullName: string;
  email: string;
  membershipNumber: string;
  membershipCategory: string;
  verificationUrl: string;
}

export async function sendHardcopyNotificationEmail(params: SendHardcopyNotificationParams): Promise<boolean> {
  const { fullName, email, membershipNumber, membershipCategory, verificationUrl } = params;

  if (!email || !email.includes("@")) {
    logger.warn({ email, fullName }, "Invalid email address for hard copy notification. Skipping delivery.");
    return false;
  }

  // Direct 1-click URL that pre-verifies and auto-opens the hard copy delivery modal
  const orderUrl = verificationUrl.includes("?")
    ? `${verificationUrl}&hardcopy=true`
    : `${verificationUrl}?hardcopy=true`;

  const subject = `Action Required: Request Your SPSP Framed Certificate Delivery — ${fullName} (${membershipNumber})`;

  const textBody = `
Dear ${fullName},

Thank you for indicating your interest in receiving the official framed physical certificate of the Society for Peace Studies and Practice (SPSP).

We are pleased to inform you that your membership credentials have been verified on the National Registry. To complete your delivery address and schedule accredited courier dispatch, please click the 1-click link below:

${orderUrl}

PAYMENT INSTRUCTIONS (₦50,000):
• Bank: First Bank of Nigeria
• Account Number: 2009241840
• Account Name: Society for Peace Studies and Practice

When you click the link above, your verified record will load automatically and the delivery dispatch form will open instantly for you to enter your recipient address and upload your payment slip.

National Secretariat
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
  `.trim();

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; max-width: 620px; margin: 0 auto; line-height: 1.6; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #071e50 0%, #0d3b82 100%); padding: 28px 24px; text-align: center; color: white;">
        <div style="font-size: 13px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #f59e0b; margin-bottom: 6px;">
          OFFICIAL FRAMED CERTIFICATE ORDER
        </div>
        <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">Society for Peace Studies and Practice</div>
        <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;">National Secretariat • Verification & Registry Division</div>
      </div>

      <!-- Content -->
      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; margin-top: 0;">Dear <strong>${fullName}</strong>,</p>

        <p style="font-size: 14px; color: #334155; margin-bottom: 20px;">
          Thank you for indicating your interest in receiving the official executive framed physical certificate of the Society for Peace Studies and Practice (SPSP).
        </p>

        <p style="font-size: 14px; color: #334155; margin-bottom: 20px;">
          Your membership credentials (<strong>${membershipNumber}</strong> - <em>${membershipCategory}</em>) have been verified on the National Registry. To complete your delivery address and schedule accredited courier dispatch, click the button below:
        </p>

        <!-- CTA Button -->
        <div style="text-align: center; margin: 28px 0 28px 0;">
          <a href="${orderUrl}" target="_blank" style="background: linear-gradient(135deg, #d97706 0%, #b45309 100%); color: #ffffff; padding: 15px 36px; text-decoration: none; font-weight: 800; font-size: 15px; border-radius: 8px; display: inline-block; box-shadow: 0 4px 8px -1px rgba(217, 119, 6, 0.35);">
            📦 Set Delivery Address &amp; Order Hard Copy
          </a>
          <p style="font-size: 11px; color: #64748b; margin-top: 8px;">
            Clicking this link automatically verifies your credential and displays the order form instantly.
          </p>
        </div>

        <!-- Bank Details Box -->
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin: 24px 0;">
          <p style="font-size: 13px; font-weight: 700; color: #92400e; margin: 0 0 10px 0;">
            🏛️ Official SPSP Bank Details for Payment (₦50,000)
          </p>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #1e293b;">
            <tr>
              <td style="padding: 4px 0; color: #78350f; width: 35%;">Bank:</td>
              <td style="padding: 4px 0; font-weight: 600;">First Bank of Nigeria</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #78350f;">Account Number:</td>
              <td style="padding: 4px 0; font-weight: 700; font-family: monospace; font-size: 15px; color: #b45309;">2009241840</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #78350f;">Account Name:</td>
              <td style="padding: 4px 0; font-weight: 600;">Society for Peace Studies and Practice</td>
            </tr>
          </table>
          <p style="font-size: 12px; color: #92400e; margin: 10px 0 0 0; line-height: 1.4;">
            Kindly make your transfer of ₦50,000 to the First Bank account above, then attach your payment slip or screenshot in the order form opened by the button above.
          </p>
        </div>

        <p style="font-size: 14px; color: #475569; margin-top: 24px;">
          If you have any questions or require special courier dispatch, please contact the National Secretariat at <a href="mailto:info@spsp.org.ng" style="color: #071e50;">info@spsp.org.ng</a>.
        </p>

        <hr style="border: 0; border-top: 1px solid #f1f5f9; margin: 28px 0;" />

        <!-- Sign-off -->
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="vertical-align: top;">
              <p style="font-size: 15px; font-weight: 700; margin: 0; color: #071e50;">John Tor Tsuwa, PhD, fspsp</p>
              <p style="font-size: 13px; margin: 2px 0 0 0; color: #64748b;">Secretary General</p>
              <p style="font-size: 12px; color: #94a3b8; margin: 2px 0 0 0;">Society for Peace Studies and Practice (SPSP)</p>
            </td>
          </tr>
        </table>
      </div>

      <!-- Footer -->
      <div style="background-color: #f8fafc; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        This is an official priority digital transmission from the Society for Peace Studies and Practice (SPSP).<br />
        Website: <a href="https://spsp.org.ng" style="color: #64748b;">www.spsp.org.ng</a> | Email: <a href="mailto:info@spsp.org.ng" style="color: #64748b;">info@spsp.org.ng</a>
      </div>
    </div>
  `;

  const priorityHeaders = {
    "X-Priority": "1 (Highest)",
    "X-MSMail-Priority": "High",
    "Importance": "High",
    "Priority": "urgent",
  };

  const smtpFrom = process.env.SMTP_FROM || `"Society for Peace Studies and Practice (SPSP)" <certificates@spsp.org.ng>`;
  const transporter = getTransporter();

  if (!transporter) {
    logger.info("======================================== MOCK HARD COPY NOTIFICATION EMAIL ========================================");
    logger.info(`To: ${email}`);
    logger.info(`Subject: ${subject}`);
    logger.info(`Order Link: ${orderUrl}`);
    logger.info(`Text Body:\n${textBody}`);
    logger.info("===================================================================================================================");
    return true;
  }

  try {
    const info = await transporter.sendMail({
      from: smtpFrom,
      to: email,
      subject: subject,
      text: textBody,
      html: htmlBody,
      headers: priorityHeaders,
    });
    logger.info({ messageId: info.messageId, email, fullName }, "Hard copy notification email sent successfully");
    return true;
  } catch (err) {
    logger.error({ err, email, fullName }, "Error sending hard copy notification email");
    return false;
  }
}

