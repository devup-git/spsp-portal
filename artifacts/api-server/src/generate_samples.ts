import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import {
  generateCertificatePdf,
  generateVerificationUrl,
  CATEGORY_TEMPLATES,
} from "./lib/certGen";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(__dirname, "../../..");

const CATEGORY_LAYOUTS: Record<string, any> = {
  "Student Member": {
    certNo: { x: 38, y: 786, maxWidth: 140 },
    qrCode: { x: 58, y: 660, size: 70 },
    headshot: null,
    name: { y: 395, maxWidth: 460 },
    date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  },
  "Associate Member": {
    certNo: { x: 38, y: 786, maxWidth: 140 },
    qrCode: { x: 58, y: 660, size: 70 },
    headshot: null,
    name: { y: 395, maxWidth: 460 },
    date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  },
  "Full Member": {
    certNo: { x: 38, y: 786, maxWidth: 140 },
    qrCode: { x: 58, y: 660, size: 70 },
    headshot: { x: 467, y: 660, width: 70, height: 70 },
    name: { y: 395, maxWidth: 460 },
    date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  },
  "Fellow": {
    certNo: { x: 38, y: 786, maxWidth: 140 },
    qrCode: { x: 58, y: 660, size: 70 },
    headshot: { x: 467, y: 660, width: 70, height: 70 },
    name: { y: 395, maxWidth: 480 },
    date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  },
};

const W = 595.28;
const H = 841.89;
const CX = W / 2;

function drawGridOverlay(page: any, font: any) {
  const gridColor = rgb(0.85, 0.85, 0.85);
  const majorColor = rgb(0.6, 0.6, 0.6);
  const textColor = rgb(0.4, 0.4, 0.4);

  // Vertical lines every 20pt, labeled every 100pt
  for (let x = 0; x <= W; x += 20) {
    const isMajor = x % 100 === 0;
    page.drawLine({
      start: { x, y: 0 },
      end: { x, y: H },
      thickness: isMajor ? 0.5 : 0.2,
      color: isMajor ? majorColor : gridColor,
    });
    if (isMajor && x > 0 && x < W - 20) {
      page.drawText(String(x), { x: x + 2, y: 10, size: 7, font, color: textColor });
      page.drawText(String(x), { x: x + 2, y: H - 15, size: 7, font, color: textColor });
    }
  }

  // Horizontal lines every 20pt, labeled every 100pt
  for (let y = 0; y <= H; y += 20) {
    const isMajor = y % 100 === 0;
    page.drawLine({
      start: { x: 0, y },
      end: { x: W, y },
      thickness: isMajor ? 0.5 : 0.2,
      color: isMajor ? majorColor : gridColor,
    });
    if (isMajor && y > 0 && y < H - 20) {
      page.drawText(String(y), { x: 5, y: y + 2, size: 7, font, color: textColor });
      page.drawText(String(y), { x: W - 25, y: y + 2, size: 7, font, color: textColor });
    }
  }
}

function drawLayoutBoundingBoxes(page: any, layout: any, font: any) {
  const boundingColor = rgb(0.9, 0.1, 0.1);
  const qrColor = rgb(0.1, 0.1, 0.9);
  const hsColor = rgb(0.1, 0.7, 0.1);

  // Cert Number
  page.drawRectangle({
    x: layout.certNo.x - 2,
    y: layout.certNo.y - 2,
    width: layout.certNo.maxWidth + 4,
    height: 15,
    borderColor: boundingColor,
    borderWidth: 0.8,
  });
  page.drawText("certNo", { x: layout.certNo.x, y: layout.certNo.y + 15, size: 7, font, color: boundingColor });

  // QR code
  page.drawRectangle({
    x: layout.qrCode.x,
    y: layout.qrCode.y,
    width: layout.qrCode.size,
    height: layout.qrCode.size,
    borderColor: qrColor,
    borderWidth: 0.8,
  });
  page.drawText("qrCode", { x: layout.qrCode.x, y: layout.qrCode.y + layout.qrCode.size + 4, size: 7, font, color: qrColor });

  // Headshot
  if (layout.headshot) {
    page.drawRectangle({
      x: layout.headshot.x,
      y: layout.headshot.y,
      width: layout.headshot.width,
      height: layout.headshot.height,
      borderColor: hsColor,
      borderWidth: 0.8,
    });
    page.drawText("headshot", { x: layout.headshot.x, y: layout.headshot.y + layout.headshot.height + 4, size: 7, font, color: hsColor });
  }

  // Name baseline
  page.drawLine({
    start: { x: CX - layout.name.maxWidth / 2, y: layout.name.y },
    end: { x: CX + layout.name.maxWidth / 2, y: layout.name.y },
    thickness: 1,
    color: rgb(0.8, 0.1, 0.8),
  });
  page.drawText("name (baseline)", { x: CX - 40, y: layout.name.y - 12, size: 7, font, color: rgb(0.8, 0.1, 0.8) });

  // Date elements
  const dateColor = rgb(0.8, 0.5, 0.1);
  page.drawLine({ start: { x: layout.date.dayX - 10, y: layout.date.y }, end: { x: layout.date.dayX + 10, y: layout.date.y }, thickness: 1.5, color: dateColor });
  page.drawText("day", { x: layout.date.dayX - 8, y: layout.date.y + 4, size: 7, font, color: dateColor });

  page.drawLine({ start: { x: layout.date.monthX - 20, y: layout.date.y }, end: { x: layout.date.monthX + 20, y: layout.date.y }, thickness: 1.5, color: dateColor });
  page.drawText("month", { x: layout.date.monthX - 12, y: layout.date.y + 4, size: 7, font, color: dateColor });

  page.drawLine({ start: { x: layout.date.yearX - 10, y: layout.date.y }, end: { x: layout.date.yearX + 10, y: layout.date.y }, thickness: 1.5, color: dateColor });
  page.drawText("year", { x: layout.date.yearX - 8, y: layout.date.y + 4, size: 7, font, color: dateColor });
}

async function main() {
  console.log("Generating Samples and Grid Test PDF...");

  // Load local spsp logo as photoUrl fallback
  const logoPath = path.resolve(__dirname, "../assets/spsp_logo.png");
  let photoDataUrl: string | null = null;
  try {
    const bytes = await fs.readFile(logoPath);
    photoDataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
    console.log("Loaded local logo asset for samples photo embedding.");
  } catch (err) {
    console.warn("Could not load local logo asset, generating samples without photo:", err);
  }

  // 1. Generate standard sample PDFs
  const samples = [
    {
      category: "Student Member",
      name: "Adewale Yusuf Benson",
      number: "SPSP/SM/2026/0001",
      code: "SPSP-SM-2026-0001",
      filename: "sample_student_member.pdf",
    },
    {
      category: "Associate Member",
      name: "Aminat Omolola Sani",
      number: "SPSP/AM/2026/0001",
      code: "SPSP-AM-2026-0001",
      filename: "sample_associate_member.pdf",
    },
    {
      category: "Full Member",
      name: "Dr. John Tor Tsuwa",
      number: "SPSP/FM/2026/0001",
      code: "SPSP-FM-2026-0001",
      filename: "sample_full_member.pdf",
    },
    {
      category: "Fellow",
      name: "Dr. Tamen T. Tamen",
      number: "SPSP/F/2026/0001",
      code: "SPSP-F-2026-0001",
      filename: "sample_certificate_fellow.pdf",
    },
  ];

  for (const sample of samples) {
    console.log(`Generating sample for ${sample.category}...`);
    const pdfBytes = await generateCertificatePdf({
      fullName: sample.name,
      membershipNumber: sample.number,
      membershipCategory: sample.category,
      issueDate: "2026-06-04",
      expiryDate: sample.category === "Student Member" ? "2027-06-04" : null,
      verificationCode: sample.code,
      verificationUrl: generateVerificationUrl(sample.code),
      photoUrl: (sample.category === "Full Member" || sample.category === "Fellow") ? photoDataUrl : null,
    });

    const dstPath = path.resolve(__dirname, "..", sample.filename);
    await fs.writeFile(dstPath, pdfBytes);
    console.log(`Saved sample: ${dstPath}`);
  }

  // 2. Generate multi-page Grid Test PDF
  console.log("Generating Grid Test PDF...");
  const gridDoc = await PDFDocument.create();
  gridDoc.registerFontkit(fontkit);
  const helvetica = await gridDoc.embedFont(StandardFonts.Helvetica);

  for (const category of ["Student Member", "Associate Member", "Full Member", "Fellow"]) {
    console.log(`Adding grid page for ${category}...`);
    const templateRelPath = CATEGORY_TEMPLATES[category];
    if (!templateRelPath) continue;

    const templateFullPath = path.resolve(__dirname, "..", templateRelPath);
    const templateBytes = await fs.readFile(templateFullPath);

    const page = gridDoc.addPage([W, H]);

    // Embed the background template PDF page
    const templateDoc = await PDFDocument.load(templateBytes);
    const [embeddedPage] = await gridDoc.embedPdf(templateDoc, [0]);
    page.drawPage(embeddedPage, { x: 0, y: 0, width: W, height: H });

    // Draw grid lines
    drawGridOverlay(page, helvetica);

    // Draw alignment boxes
    const layout = CATEGORY_LAYOUTS[category];
    if (layout) {
      drawLayoutBoundingBoxes(page, layout, helvetica);
    }
  }

  const gridBytes = await gridDoc.save();

  // Save to api-server assets
  const gridAssetsPath = path.resolve(__dirname, "../assets/test_grid_templates.pdf");
  await fs.writeFile(gridAssetsPath, gridBytes);
  console.log(`Saved Assets Grid PDF: ${gridAssetsPath}`);

  // Save to spsp-portal public (for browser downloads)
  const gridPublicPath = path.resolve(workspaceRoot, "artifacts/spsp-portal/public/grid-test.pdf");
  await fs.mkdir(path.dirname(gridPublicPath), { recursive: true });
  await fs.writeFile(gridPublicPath, gridBytes);
  console.log(`Saved Public Portal Grid PDF: ${gridPublicPath}`);

  console.log("All sample and grid generation tasks completed successfully!");
}

main().catch(console.error);
