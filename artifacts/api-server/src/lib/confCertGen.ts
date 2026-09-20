import { PDFDocument, rgb, StandardFonts, PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import path from "path";
import fs from "fs/promises";
import { loadAsset } from "./assetLoader";
import { stripTitle } from "./certGen";

// ─────────────────────────────────────────────────────────────────────────────
// CONFERENCE PARTICIPATION CERTIFICATE PDF GENERATOR
// ─────────────────────────────────────────────────────────────────────────────
// Generates A4 Landscape certificates matching the SPSP 20th Conference
// official design. Uses the authentic high-resolution template image
// (attached_assets/participants cert.jpg) and overlays the dynamic fields
// (Participant Name and Paper Title) using BlackKiyrand blackletter typography.
// ─────────────────────────────────────────────────────────────────────────────

// A4 Landscape dimensions in PDF points (72 pt/inch)
const W = 841.89;
const H = 595.28;
const CX = W / 2;

// Brand Colors
const THEME_RED = rgb(184 / 255, 42 / 255, 44 / 255); // #b82a2c - Exact crimson/red matching "THEME: 'Security Governance and Global Uncertainties'"
const DARK_NAVY = rgb(0.04, 0.11, 0.28);       // #0A1C47 - Matching template lettering
const TEAL = rgb(18 / 255, 81 / 255, 91 / 255);          // #12515b - Matching template Dated this and Lead City University
const GOLD = rgb(0.76, 0.60, 0.30);            // #C29A4C
const MUTED = rgb(0.45, 0.45, 0.45);

// ── Cache Template & Fonts ──────────────────────────────────────────────────
let _templateBytes: Buffer | null = null;
let _templateAttempted = false;

async function getTemplateBytes(): Promise<Buffer | null> {
  if (_templateAttempted) return _templateBytes;
  _templateAttempted = true;

  try {
    _templateBytes = await loadAsset("participants_cert_template.jpg");
    return _templateBytes;
  } catch (err) {
    console.warn("⚠️ Conference template image not loaded via primary loader:", err);
  }

  try {
    _templateBytes = await loadAsset("participants cert.jpg");
    return _templateBytes;
  } catch (err) {
    console.warn("⚠️ Conference template image not found:", err);
    return null;
  }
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
}

export function generateConferenceVerificationCode(serial: number): string {
  return `SPSP-CONF-20-2026-${String(serial).padStart(4, "0")}`;
}

export async function generateConferenceCertificatePdf(
  params: ConferenceCertParams,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const page = pdfDoc.addPage([W, H]);

  // ── 1. Embed Authentic Certificate Template ───────────────────────────────
  const templateBytes = await getTemplateBytes();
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

  // ── 3. Render Participant Name (Blackletter) ──────────────────────────────
  // Center baseline between "THIS IS TO CERTIFY THAT" and first gold line
  const nameMaxWidth = 640;
  const cleanName = stripTitle(params.fullName) || params.fullName.trim();

  let nameSize = blackFont ? 34 : 30;
  const MIN_NAME_SIZE = 18;
  while (nameSize > MIN_NAME_SIZE && displayFont.widthOfTextAtSize(cleanName, nameSize) > nameMaxWidth) {
    nameSize -= 0.5;
  }

  const nameW = displayFont.widthOfTextAtSize(cleanName, nameSize);
  const nameY = 289; // Baseline ~11 pt above the gold line at y ~ 278
  page.drawText(cleanName, {
    x: (W - nameW) / 2,
    y: nameY,
    size: nameSize,
    font: displayFont,
    color: THEME_RED,
  });

  // ── 4. Render Paper Title (Blackletter) ────────────────────────────────────
  // Center baseline between "TITLE OF PAPER PRESENTED:" and second gold line
  const paperMaxWidth = 620;
  const cleanPaper = params.paperTitle.trim();

  let paperSize = blackFont ? 23 : 20;
  const MIN_SINGLE_LINE_SIZE = 14;

  while (paperSize > MIN_SINGLE_LINE_SIZE && displayFont.widthOfTextAtSize(cleanPaper, paperSize) > paperMaxWidth) {
    paperSize -= 0.5;
  }

  if (displayFont.widthOfTextAtSize(cleanPaper, paperSize) <= paperMaxWidth) {
    // Fits on single line
    const paperW = displayFont.widthOfTextAtSize(cleanPaper, paperSize);
    const paperY = 195; // Baseline ~9 pt above the gold line at y ~ 186
    page.drawText(cleanPaper, {
      x: (W - paperW) / 2,
      y: paperY,
      size: paperSize,
      font: displayFont,
      color: THEME_RED,
    });
  } else {
    // Multi-line wrap
    const wrappedSize = blackFont ? 14 : 12;
    const lines = wrapText(cleanPaper, displayFont, wrappedSize, paperMaxWidth);
    if (lines.length <= 2) {
      const line1Y = 203;
      const line2Y = 189;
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
      const smallSize = 11.5;
      const smallLines = wrapText(cleanPaper, displayFont, smallSize, paperMaxWidth);
      const startY = 207;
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

  // ── 5. Render Certificate ID in Top Right Corner ──────────────────────────
  if (params.verificationCode) {
    const certIdText = `Certificate ID: ${params.verificationCode}`;
    const certIdSize = 9.0;
    const certIdW = helveticaBold.widthOfTextAtSize(certIdText, certIdSize);
    const certIdX = 804 - certIdW;
    const certIdY = 534;
    page.drawText(certIdText, {
      x: certIdX,
      y: certIdY,
      size: certIdSize,
      font: helveticaBold,
      color: THEME_RED,
    });
  }

  // ── 6. Render Conference Dates & Year (Font Size 10.5) ──────────────────────
  const dateText = "October 6th - 8th";
  const dateSize = 10.5;
  const dateW = helveticaBold.widthOfTextAtSize(dateText, dateSize);
  // Center over date underline (line center ~ 236.8 pt, baseline y: 124 pt)
  page.drawText(dateText, {
    x: 236.8 - dateW / 2,
    y: 124,
    size: dateSize,
    font: helveticaBold,
    color: TEAL,
  });

  const yearText = "2026";
  const yearSize = 10.5;
  const yearW = helveticaBold.widthOfTextAtSize(yearText, yearSize);
  // Center over year underline (line center ~ 674.6 pt, baseline y: 122 pt)
  page.drawText(yearText, {
    x: 674.6 - yearW / 2,
    y: 122,
    size: yearSize,
    font: helveticaBold,
    color: TEAL,
  });

  // ── 6. PDF Metadata ───────────────────────────────────────────────────────
  pdfDoc.setTitle(`SPSP Certificate of Participation - ${params.fullName}`);
  pdfDoc.setAuthor("Society for Peace Studies and Practice (SPSP)");
  pdfDoc.setSubject("20th Conference and General Assembly - Certificate of Participation");
  pdfDoc.setKeywords(["SPSP", "Conference", "Participation", "Certificate", params.fullName]);
  pdfDoc.setCreator("SPSP Certificate Generation Engine");

  return pdfDoc.save();
}
