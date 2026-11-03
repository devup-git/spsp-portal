import { PDFDocument, rgb, StandardFonts, PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import path from "path";
import fs from "fs/promises";
import { loadAsset } from "./assetLoader";
import { stripTitle } from "./certGen";

// ─────────────────────────────────────────────────────────────────────────────
// CONFERENCE PARTICIPATION CERTIFICATE PDF GENERATOR (A4 PORTRAIT)
// ─────────────────────────────────────────────────────────────────────────────
// Generates A4 Portrait certificates matching the SPSP 20th Conference
// official design. Uses the authentic high-resolution portrait template
// (assets/participants_cert_portrait_template.jpg) and overlays the dynamic fields
// (Participant Name, Paper Title, Dates, Certificate ID, and QR code)
// using BlackKiyrand blackletter typography.
// ─────────────────────────────────────────────────────────────────────────────

// A4 Portrait dimensions in PDF points (72 pt/inch)
const W = 595.28;
const H = 841.89;
const CX = W / 2;

// Brand Colors
const THEME_RED = rgb(184 / 255, 42 / 255, 44 / 255); // #b82a2c - Exact crimson/red matching SPSP header & theme
const DARK_NAVY = rgb(0.04, 0.11, 0.28);               // #0A1C47 - Matching template lettering
const TEAL = rgb(18 / 255, 81 / 255, 91 / 255);          // #12515b - Matching template Dated this and Lead City University
const GOLD = rgb(0.76, 0.60, 0.30);                    // #C29A4C
const MUTED = rgb(0.45, 0.45, 0.45);

// ── Cache Template & Fonts ──────────────────────────────────────────────────
let _portraitTemplateBytes: Buffer | null = null;
let _portraitTemplateAttempted = false;

async function getPortraitTemplateBytes(): Promise<Buffer | null> {
  if (_portraitTemplateBytes) return _portraitTemplateBytes;

  const candidateTemplates = [
    "participants_cert_portrait_template.png",
    "participants_cert_portrait_template.jpg",
    "conference_cert_portrait_reference.png"
  ];

  for (const tName of candidateTemplates) {
    try {
      _portraitTemplateBytes = await loadAsset(tName);
      if (_portraitTemplateBytes && _portraitTemplateBytes.length > 0) {
        return _portraitTemplateBytes;
      }
    } catch {}
  }

  console.warn("⚠️ Portrait conference template image not loaded");
  return null;
}

let _blackFontBytes: Uint8Array | null = null;
let _blackFontAttempted = false;

async function getBlackletterFontBytes(): Promise<Uint8Array | null> {
  if (_blackFontAttempted) return _blackFontBytes ? new Uint8Array(_blackFontBytes) : null;
  _blackFontAttempted = true;

  const fontNames = [
    "BlackKiyrand-Regular.ttf",
    "UnifrakturCook-Bold.ttf",
    "UnifrakturMaguntia-Book.ttf",
  ];

  for (const fn of fontNames) {
    try {
      const fontBuf = await loadAsset(fn);
      _blackFontBytes = new Uint8Array(fontBuf.buffer as ArrayBuffer, fontBuf.byteOffset, fontBuf.byteLength);
      return new Uint8Array(_blackFontBytes);
    } catch {
      continue;
    }
  }

  console.warn("⚠️ Blackletter font not found, falling back to StandardFonts.TimesRoman");
  return null;
}

// ── Text Wrapping Helper ────────────────────────────────────────────────────
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERFACES & EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

export interface ConferenceCertParams {
  fullName: string;
  paperTitle: string;
  verificationCode?: string;
  verificationUrl?: string;
}

export function generateConferenceVerificationCode(serial: number): string {
  return `SPSP-CONF-20-2026-${String(serial).padStart(4, "0")}`;
}

export async function generateConferenceCertificatePdf(
  params: ConferenceCertParams,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  // A4 Portrait Page
  const page = pdfDoc.addPage([W, H]);

  // ── 1. Embed Authentic Portrait Certificate Template ───────────────────────
  const templateBytes = await getPortraitTemplateBytes();
  if (templateBytes) {
    const isPng = templateBytes[0] === 0x89 && templateBytes[1] === 0x50;
    const templateImg = isPng
      ? await pdfDoc.embedPng(templateBytes)
      : await pdfDoc.embedJpg(templateBytes);
    page.drawImage(templateImg, { x: 0, y: 0, width: W, height: H });
  } else {
    // Fallback: draw minimal background if template missing
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(0.99, 0.98, 0.96) });
  }

  // ── 2. Embed Blackletter and Standard Fonts ───────────────────────────────
  const timesRomanBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const blackBytes = await getBlackletterFontBytes();
  let blackFont: PDFFont | null = null;
  if (blackBytes) {
    try {
      blackFont = await pdfDoc.embedFont(blackBytes);
    } catch (err) {
      console.error("Error embedding Blackletter font:", err);
    }
  }
  const displayFont = blackFont || timesRomanBold;

  // ── 3. Render Participant Name (Blackletter typography) ───────────────────
  // Centered between "THIS IS TO CERTIFY THAT" and the gold diamond line (line at Y ~ 381.5)
  const nameMaxWidth = 480;
  const cleanName = stripTitle(params.fullName) || params.fullName.trim();

  let nameSize = blackFont ? 26 : 23;
  const MIN_NAME_SIZE = 15;
  while (nameSize > MIN_NAME_SIZE && displayFont.widthOfTextAtSize(cleanName, nameSize) > nameMaxWidth) {
    nameSize -= 0.5;
  }

  const nameW = displayFont.widthOfTextAtSize(cleanName, nameSize);
  const nameY = 391; // Baseline above the gold diamond line
  page.drawText(cleanName, {
    x: (W - nameW) / 2,
    y: nameY,
    size: nameSize,
    font: displayFont,
    color: THEME_RED,
  });

  // ── 4. Render Paper Title (Calligraphic / Elegant Blackletter) ────────────
  // Centered above the second gold diamond underline (line at Y ~ 256.5)
  const paperMaxWidth = 470;
  const cleanPaper = params.paperTitle.trim();

  let paperSize = blackFont ? 14 : 12;
  const MIN_SINGLE_LINE_SIZE = 11;

  while (paperSize > MIN_SINGLE_LINE_SIZE && displayFont.widthOfTextAtSize(cleanPaper, paperSize) > paperMaxWidth) {
    paperSize -= 0.5;
  }

  if (displayFont.widthOfTextAtSize(cleanPaper, paperSize) <= paperMaxWidth) {
    // Fits on single line
    const paperW = displayFont.widthOfTextAtSize(cleanPaper, paperSize);
    const paperY = 265; // Baseline above the second gold line
    page.drawText(cleanPaper, {
      x: (W - paperW) / 2,
      y: paperY,
      size: paperSize,
      font: displayFont,
      color: THEME_RED,
    });
  } else {
    // Multi-line wrap
    const wrappedSize = blackFont ? 12 : 10.5;
    const lines = wrapText(cleanPaper, displayFont, wrappedSize, paperMaxWidth);
    if (lines.length <= 2) {
      const line1Y = 277;
      const line2Y = 264;
      const yPositions = [line1Y, line2Y];
      lines.forEach((line, idx) => {
        const lw = displayFont.widthOfTextAtSize(line, wrappedSize);
        page.drawText(line, {
          x: (W - lw) / 2,
          y: yPositions[idx] ?? line2Y,
          size: wrappedSize,
          font: displayFont,
          color: THEME_RED,
        });
      });
    } else {
      // 3 lines fallback
      const smallSize = 9.5;
      const smallLines = wrapText(cleanPaper, displayFont, smallSize, paperMaxWidth);
      const startY = 286;
      const spacing = 12;
      smallLines.forEach((line, idx) => {
        const lw = displayFont.widthOfTextAtSize(line, smallSize);
        page.drawText(line, {
          x: (W - lw) / 2,
          y: startY - idx * spacing,
          size: smallSize,
          font: displayFont,
          color: THEME_RED,
        });
      });
    }
  }

  // ── 5. Render Certificate ID in Top-Right Corner ──────────────────────────
  if (params.verificationCode) {
    const certIdText = `Certificate ID: ${params.verificationCode}`;
    const certIdSize = 8.5;
    const certIdW = helveticaBold.widthOfTextAtSize(certIdText, certIdSize);
    const certIdX = W - 22 - certIdW;
    const certIdY = 809.5;
    page.drawText(certIdText, {
      x: certIdX,
      y: certIdY,
      size: certIdSize,
      font: helveticaBold,
      color: THEME_RED,
    });
  }

  // ── 8. PDF Metadata ───────────────────────────────────────────────────────
  pdfDoc.setTitle(`SPSP Certificate of Participation - ${params.fullName}`);
  pdfDoc.setAuthor("Society for Peace Studies and Practice (SPSP)");
  pdfDoc.setSubject("20th Conference and General Assembly - Certificate of Participation");
  pdfDoc.setKeywords(["SPSP", "Conference", "Participation", "Certificate", params.fullName]);
  pdfDoc.setCreator("SPSP Certificate Generation Engine");

  return pdfDoc.save();
}
