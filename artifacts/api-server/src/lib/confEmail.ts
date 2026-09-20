import nodemailer from "nodemailer";
import { logger } from "./logger";

// ─────────────────────────────────────────────────────────────────────────────
// CONFERENCE PARTICIPATION CERTIFICATE — EMAIL DELIVERY
// ─────────────────────────────────────────────────────────────────────────────
// Sends an email to conference participants with a download link to their
// participation certificate. Does NOT attach the PDF.
// ─────────────────────────────────────────────────────────────────────────────

function getTransporter(): nodemailer.Transporter | null {
  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (host && user && pass && user.trim() !== "" && pass.trim() !== "") {
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      tls: {
        rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== "false",
      },
    });
  }
  return null;
}

export interface ConferenceEmailParams {
  fullName: string;
  email: string;
  paperTitle: string;
  downloadUrl: string;
  verificationCode: string;
}

export async function sendConferenceCertificateEmail(params: ConferenceEmailParams): Promise<boolean> {
  const { fullName, email, paperTitle, downloadUrl, verificationCode } = params;

  if (!email || !email.includes("@")) {
    logger.warn({ email, fullName }, "Invalid or missing email address for conference participant. Skipping.");
    return false;
  }

  const subject = `Your SPSP 20th Conference Certificate of Participation — ${fullName}`;

  const textBody = `
Dear ${fullName},

Thank you for your participation and paper presentation at the 20th Conference and General Assembly of the Society for Peace Studies and Practice (SPSP).

Theme: "Security Governance and Global Uncertainties"
Venue: Lead City University, Ibadan, Oyo State, Nigeria
Dates: October 6th – 8th, 2026

Your Paper: ${paperTitle}

Your official Certificate of Participation is ready for download. Click the link below to download your certificate:

${downloadUrl}

Certificate Reference: ${verificationCode}

If you have any questions, please contact the SPSP Secretariat.

With warm regards,

John Tor Tsuwa, PhD, fspsp
Secretary General
Society for Peace Studies and Practice (SPSP)
https://spsp.org.ng
  `.trim();

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; max-width: 620px; margin: 0 auto; line-height: 1.6; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #071e50 0%, #1a6b6a 100%); padding: 28px 24px; text-align: center; color: white;">
        <div style="font-size: 11px; font-weight: 700; letter-spacing: 2.5px; text-transform: uppercase; color: #f59e0b; margin-bottom: 8px;">
          20TH CONFERENCE &amp; GENERAL ASSEMBLY
        </div>
        <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">Certificate of Participation</div>
        <div style="font-size: 12px; opacity: 0.85; margin-top: 6px;">Society for Peace Studies and Practice (SPSP)</div>
      </div>

      <!-- Content -->
      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; margin-top: 0;">Dear <strong>${fullName}</strong>,</p>

        <p style="font-size: 14px; color: #334155;">
          Thank you for your participation and paper presentation at the <strong>20th Conference and General Assembly</strong> of the Society for Peace Studies and Practice (SPSP).
        </p>

        <!-- Conference Details Card -->
        <div style="background-color: #f0fdfa; border: 1px solid #ccfbf1; border-radius: 8px; padding: 16px; margin: 20px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 4px 0; color: #64748b; width: 30%;">Theme:</td>
              <td style="padding: 4px 0; font-weight: 700; color: #1a6b6a; font-style: italic;">"Security Governance and Global Uncertainties"</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Venue:</td>
              <td style="padding: 4px 0; font-weight: 600; color: #071e50;">Lead City University, Ibadan, Oyo State, Nigeria</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Dates:</td>
              <td style="padding: 4px 0; font-weight: 600; color: #334155;">October 6th – 8th, 2026</td>
            </tr>
          </table>
        </div>

        <!-- Paper Title -->
        <div style="background-color: #f8fafc; border-left: 4px solid #1a6b6a; padding: 12px 16px; margin: 20px 0; border-radius: 0 8px 8px 0;">
          <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px;">Your Paper</div>
          <div style="font-size: 14px; font-weight: 600; color: #071e50;">${paperTitle}</div>
        </div>

        <p style="font-size: 14px; color: #475569;">
          Your official <strong>Certificate of Participation</strong> is ready. Click the button below to download your certificate.
        </p>

        <!-- CTA Button -->
        <div style="text-align: center; margin: 28px 0;">
          <a href="${downloadUrl}" target="_blank" style="background: linear-gradient(135deg, #1a6b6a 0%, #0d3b82 100%); color: #ffffff; padding: 16px 36px; text-decoration: none; font-weight: 700; font-size: 16px; border-radius: 8px; display: inline-block; box-shadow: 0 4px 6px -1px rgba(26, 107, 106, 0.3);">
            📄 Download Your Certificate
          </a>
        </div>

        <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-bottom: 8px;">
          Certificate Reference: <strong style="font-family: monospace; color: #1a6b6a;">${verificationCode}</strong>
        </p>
        <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-bottom: 24px;">
          Direct Download Link: <br/>
          <a href="${downloadUrl}" style="color: #2563eb; word-break: break-all; font-size: 11px;">${downloadUrl}</a>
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
        This is an official communication from the Society for Peace Studies and Practice (SPSP).<br/>
        Website: <a href="https://spsp.org.ng" style="color: #64748b;">www.spsp.org.ng</a> | Email: <a href="mailto:info@spsp.org.ng" style="color: #64748b;">info@spsp.org.ng</a>
      </div>
    </div>
  `;

  const smtpFrom = process.env.SMTP_FROM || `"Society for Peace Studies and Practice (SPSP)" <certificates@spsp.org.ng>`;
  const transporter = getTransporter();

  if (!transporter) {
    // Mock Mode
    logger.info("======================================== MOCK CONFERENCE EMAIL ========================================");
    logger.info(`To: ${email}`);
    logger.info(`From: ${smtpFrom}`);
    logger.info(`Subject: ${subject}`);
    logger.info(`Download URL: ${downloadUrl}`);
    logger.info(`Paper: ${paperTitle}`);
    logger.info("=======================================================================================================");
    return true;
  }

  try {
    const info = await transporter.sendMail({
      from: smtpFrom,
      to: email,
      subject,
      text: textBody,
      html: htmlBody,
      headers: {
        "X-Priority": "1 (Highest)",
        "X-MSMail-Priority": "High",
        "Importance": "High",
      },
    });
    logger.info({ messageId: info.messageId, email, fullName }, "Conference certificate email sent successfully");
    return true;
  } catch (err) {
    logger.error({ err, email, fullName }, "Error sending conference certificate email");
    return false;
  }
}
