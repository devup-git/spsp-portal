import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import jpeg from "jpeg-js";
import path from "path";
import fs from "fs/promises";
import { loadAsset } from "./assetLoader";
import { optimizePhotoBuffer } from "./imageOptimizer";

export const CATEGORY_CODES: Record<string, string> = {
  "Student Member": "SM",
  "Associate Member": "AM",
  "Full Member": "FM",
  "Fellow": "F",
  "Honorary Fellow": "HF",
  "Institutional Member": "IM",
};

export const CATEGORY_TEMPLATES: Record<string, string> = {
  "Student Member": "assets/student member_template.jpg",
  "Associate Member": "assets/Assocate member_template.jpg",
  "Full Member": "assets/full member_template.jpg",
  "Fellow": "assets/fellow_template1.jpg",
  "Honorary Fellow": "assets/fellow_template1.jpg",
  "Institutional Member": "assets/full member_template.jpg",
};

// ── Per-category layout coordinates ────────────────────────────────────────────
// All templates are 1414×2000 px, mapped to A4 portrait (595.28×841.89 pt).
// PDF coordinate system: origin at bottom-left, Y increases upward.
// ──────────────────────────────────────────────────────────────────────────────

interface CategoryLayout {
  // Certificate number (e.g. SPSP/F/2010/002) — red text, top-left
  certNo: { x: number; y: number; maxWidth: number };
  // QR code — top-left, below cert number
  qrCode: { x: number; y: number; size: number };
  // Headshot — top-right (Full Member & Fellow only)
  headshot: { x: number; y: number; width: number; height: number } | null;
  // Member name — Y baseline
  name: { y: number; maxWidth: number };
  // Date line — "Dated this ___ Day of ____ 20__"
  date: { dayX: number; monthX: number; yearX: number; y: number };
  // Fellow post-nominal handling
  isFellow: boolean;
}

const LAYOUT_STUDENT: CategoryLayout = {
  certNo: { x: 38, y: 786, maxWidth: 140 },
  qrCode: { x: 58, y: 660, size: 70 },
  headshot: null,
  name: { y: 395, maxWidth: 460 },
  date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  isFellow: false,
};

const LAYOUT_ASSOCIATE: CategoryLayout = {
  certNo: { x: 38, y: 786, maxWidth: 140 },
  qrCode: { x: 58, y: 660, size: 70 },
  headshot: null,
  name: { y: 395, maxWidth: 460 },
  date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  isFellow: false,
};

const LAYOUT_FULL_MEMBER: CategoryLayout = {
  certNo: { x: 38, y: 786, maxWidth: 140 },
  qrCode: { x: 58, y: 660, size: 70 },
  headshot: { x: 467, y: 660, width: 70, height: 70 },
  name: { y: 395, maxWidth: 460 },
  date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  isFellow: false,
};

const LAYOUT_FELLOW: CategoryLayout = {
  certNo: { x: 38, y: 786, maxWidth: 140 },
  qrCode: { x: 58, y: 660, size: 70 },
  headshot: { x: 467, y: 660, width: 70, height: 70 },
  name: { y: 395, maxWidth: 480 },
  date: { dayX: 225, monthX: 364, yearX: 452, y: 189 },
  isFellow: true,
};

const CATEGORY_LAYOUTS: Record<string, CategoryLayout> = {
  "Student Member": LAYOUT_STUDENT,
  "Associate Member": LAYOUT_ASSOCIATE,
  "Full Member": LAYOUT_FULL_MEMBER,
  "Fellow": LAYOUT_FELLOW,
  "Honorary Fellow": LAYOUT_FELLOW,
  "Institutional Member": LAYOUT_FULL_MEMBER,
};

// ── Module-level font cache ────────────────────────────────────────────────────
let _blackKiyrandFontBytes: Uint8Array | null = null;
let _blackKiyrandFontAttempted = false;

const workspaceRoot = process.cwd().endsWith(path.join("artifacts", "api-server"))
  ? path.resolve(process.cwd(), "../..")
  : process.cwd();

const blackKiyrandFontPath = path.resolve(
  workspaceRoot,
  "artifacts/api-server/assets/BlackKiyrand-Regular.ttf"
);

const fallbackFontPath = path.resolve(
  workspaceRoot,
  "artifacts/api-server/assets/UnifrakturMaguntia-Book.ttf"
);

async function getBlackKiyrandFontBytes(): Promise<Uint8Array | null> {
  if (_blackKiyrandFontAttempted) return _blackKiyrandFontBytes ? new Uint8Array(_blackKiyrandFontBytes) : null;
  _blackKiyrandFontAttempted = true;

  try {
    const fontBuf = await loadAsset("BlackKiyrand-Regular.ttf");
    _blackKiyrandFontBytes = new Uint8Array(fontBuf.buffer as ArrayBuffer, fontBuf.byteOffset, fontBuf.byteLength);
    return new Uint8Array(_blackKiyrandFontBytes);
  } catch (err) {
    console.warn("⚠️ Black Kiyrand font not loaded via primary loader, trying fallback...");
  }

  try {
    const fallbackBuf = await loadAsset("UnifrakturMaguntia-Book.ttf");
    _blackKiyrandFontBytes = new Uint8Array(fallbackBuf.buffer as ArrayBuffer, fallbackBuf.byteOffset, fallbackBuf.byteLength);
    return new Uint8Array(_blackKiyrandFontBytes);
  } catch (err) {
    console.error("❌ No Blackletter font available:", err);
  }

  return null;
}

export function generateVerificationCode(
  category: string,
  year: number,
  serial: number,
): string {
  const code = CATEGORY_CODES[category] ?? "MB";
  const paddedSerial = String(serial).padStart(4, "0");
  return `SPSP-${code}-${year}-${paddedSerial}`;
}

export function generateMembershipNumber(
  category: string,
  year: number,
  serial: number,
): string {
  const code = CATEGORY_CODES[category] ?? "MB";
  const paddedSerial = String(serial).padStart(3, "0");
  return `SPSP/${code}/${year}/${paddedSerial}`;
}

export function stripTitle(name: string): string {
  if (!name) return "";
  let clean = name.trim().replace(/\s+/g, " ");
  const titleRegex = /^(Prof\.|Professor|Assoc\.\s*Prof\.|Dr\.|Doctor|Barr\.|Barrister|Engr\.|Engineer|Arc\.|Architect|Pharm\.|Pharmacist|Chief|Hon\.|Honourable|Pastor|Rev\.|Reverend|Bishop|Evang\.|Evangelist|Alhaji|Alhaja|Hajia|Hajiya|Mr\.|Mr|Mrs\.|Mrs|Miss|Ms\.|Ms|Sir|Lady|Brig\.\s*Gen\.|Brigadier\s*General|Major\s*General|General|Col\.|Colonel|Lt\.\s*Col\.|Commodore|Captain)\s+/i;
  let prev = "";
  while (prev !== clean) {
    prev = clean;
    clean = clean.replace(titleRegex, "").trim();
    clean = clean.replace(/^\((Prof\.|Dr\.|Mrs\.|Mr\.|Barr\.|Engr\.|Chief)\)\s*/i, "").trim();
  }
  return clean;
}

export function generateVerificationUrl(verificationCode: string): string {
  let baseUrl = "https://spspcertificate.vercel.app";
  if (process.env.APP_URL) {
    baseUrl = process.env.APP_URL;
  } else if (process.env.VERCEL_URL) {
    baseUrl = `https://${process.env.VERCEL_URL}`;
  } else if (process.env.REPLIT_DOMAINS) {
    baseUrl = `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`;
  }
  return `${baseUrl}/verify/${verificationCode}`;
}

/** Compute cohort string from an issue date. E.g. "September 2026 National Induction" */
export function computeCohort(issueDate: string | null | undefined): string {
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  try {
    const d = issueDate ? new Date(issueDate) : new Date();
    if (isNaN(d.getTime())) {
      const now = new Date();
      return `${monthNames[now.getUTCMonth()]} ${now.getUTCFullYear()} National Induction`;
    }
    return `${monthNames[d.getUTCMonth()]} ${d.getUTCFullYear()} National Induction`;
  } catch {
    const now = new Date();
    return `${monthNames[now.getUTCMonth()]} ${now.getUTCFullYear()} National Induction`;
  }
}

// ── Cached template bytes map ──────────────────────────────────────────────────
const _templateCache = new Map<string, Buffer>();

async function getTemplateBytesForCategory(category: string): Promise<Buffer> {
  const relativePath = CATEGORY_TEMPLATES[category] ?? "assets/full member_template.jpg";
  const filename = path.basename(relativePath);

  if (_templateCache.has(filename)) {
    return _templateCache.get(filename)!;
  }

  try {
    const bytes = await loadAsset(filename);
    _templateCache.set(filename, bytes);
    return bytes;
  } catch (err) {
    console.error(`Error loading template for category ${category} (${filename}):`, err);
    const fallbackBytes = await loadAsset("full member_template.jpg");
    return fallbackBytes;
  }
}

export function transformGoogleDriveUrl(url: string): string {
  if (!url || typeof url !== "string") return url;
  const trimmed = url.trim().replace(/^["']|["']$/g, "");
  // Transform Google Drive links to direct streaming thumbnail image links
  const fileDMatch = trimmed.match(/(?:\/file\/d\/|\/d\/)([a-zA-Z0-9_-]+)/);
  if (fileDMatch && fileDMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${fileDMatch[1]}&sz=w1000`;
  }
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch && idMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${idMatch[1]}&sz=w1000`;
  }
  const openMatch = trimmed.match(/\/open\?id=([a-zA-Z0-9_-]+)/);
  if (openMatch && openMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${openMatch[1]}&sz=w1000`;
  }
  // Dropbox direct link
  if (trimmed.includes("dropbox.com")) {
    if (trimmed.includes("dl=0")) return trimmed.replace("dl=0", "raw=1");
    if (!trimmed.includes("raw=1") && !trimmed.includes("dl=1")) {
      return trimmed.includes("?") ? `${trimmed}&raw=1` : `${trimmed}?raw=1`;
    }
  }
  // OneDrive direct link
  if (trimmed.includes("1drv.ms") || trimmed.includes("onedrive.live.com")) {
    if (!trimmed.includes("download=1")) {
      return trimmed.includes("?") ? `${trimmed}&download=1` : `${trimmed}?download=1`;
    }
  }
  return trimmed;
}

export async function generateQrCodeDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 600,
    margin: 0,
    color: { dark: "#000000", light: "#FFFFFF" },
  });
}

function getOrdinalDay(day: number): string {
  if (isNaN(day) || day < 1 || day > 31) return String(day);
  const j = day % 10;
  const k = day % 100;
  if (j === 1 && k !== 11) {
    return `${day}st`;
  }
  if (j === 2 && k !== 12) {
    return `${day}nd`;
  }
  if (j === 3 && k !== 13) {
    return `${day}rd`;
  }
  return `${day}th`;
}

function parseDateComponents(dateStr: string): { day: string; month: string; yearShort: string } {
  try {
    if (!dateStr) return { day: "___", month: "____________", yearShort: "__" };
    const cleanStr = String(dateStr).trim().split("T")[0];
    const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

    // YYYY-MM-DD or YYYY/MM/DD
    const matchYMD = cleanStr.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (matchYMD) {
      const year = matchYMD[1];
      const monthIdx = parseInt(matchYMD[2], 10) - 1;
      const dayNum = parseInt(matchYMD[3], 10);
      const month = MONTHS[monthIdx] || "____________";
      const day = getOrdinalDay(dayNum);
      const yearShort = year.length >= 2 ? year.slice(-2) : year;
      return { day, month, yearShort };
    }

    // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY
    const matchDMY = cleanStr.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
    if (matchDMY) {
      const dayNum = parseInt(matchDMY[1], 10);
      const monthIdx = parseInt(matchDMY[2], 10) - 1;
      const year = matchDMY[3];
      const month = MONTHS[monthIdx] || "____________";
      const day = getOrdinalDay(dayNum);
      const yearShort = year.length >= 2 ? year.slice(-2) : year;
      return { day, month, yearShort };
    }

    const d = new Date(cleanStr.includes("T") ? cleanStr : cleanStr + "T00:00:00Z");
    if (!isNaN(d.getTime())) {
      const dayNum = d.getUTCDate();
      const day = getOrdinalDay(dayNum);
      const month = d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }).toUpperCase();
      const fullYear = String(d.getUTCFullYear());
      const yearShort = fullYear.length >= 2 ? fullYear.slice(-2) : fullYear;
      return { day, month, yearShort };
    }
    return { day: "___", month: "____________", yearShort: "__" };
  } catch {
    return { day: "___", month: "____________", yearShort: "__" };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Portrait PDF generation (A4 Portrait: 595.28 x 841.89 pt)
// ─────────────────────────────────────────────────────────────────────────────
const W = 595.28;
const H = 841.89;
const CX = W / 2;

export async function generateCertificatePdf(params: {
  fullName: string;
  membershipNumber: string;
  membershipCategory: string;
  issueDate: string;
  expiryDate: string | null;
  verificationCode: string;
  verificationUrl: string;
  photoUrl?: string | null;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const page = pdfDoc.addPage([W, H]);

  const layout = CATEGORY_LAYOUTS[params.membershipCategory] ?? LAYOUT_FULL_MEMBER;

  // ── 1. Embed category-specific template background ─────────────────────────
  const templateBytes = await getTemplateBytesForCategory(params.membershipCategory);
  const isPdf = templateBytes[0] === 0x25 && templateBytes[1] === 0x50 && templateBytes[2] === 0x44 && templateBytes[3] === 0x46;

  if (isPdf) {
    const templateDoc = await PDFDocument.load(templateBytes);
    const [embeddedPage] = await pdfDoc.embedPdf(templateDoc, [0]);
    page.drawPage(embeddedPage, { x: 0, y: 0, width: W, height: H });
  } else {
    const isPng = templateBytes[0] === 0x89 && templateBytes[1] === 0x50 && templateBytes[2] === 0x4e && templateBytes[3] === 0x47;
    const templateImage = isPng
      ? await pdfDoc.embedPng(templateBytes)
      : await pdfDoc.embedJpg(templateBytes);
    page.drawImage(templateImage, { x: 0, y: 0, width: W, height: H });
  }

  // ── 2. Load fonts ─────────────────────────────────────────────────────────
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const timesRomanBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const blackKiyrandBytes = await getBlackKiyrandFontBytes();
  let blackKiyrandFont: Awaited<ReturnType<typeof pdfDoc.embedFont>> | null = null;
  if (blackKiyrandBytes) {
    try {
      blackKiyrandFont = await pdfDoc.embedFont(blackKiyrandBytes);
    } catch (err) {
      console.error("Error embedding Black Kiyrand font in PDF:", err);
      blackKiyrandFont = null;
    }
  }
  const nameFont = blackKiyrandFont ?? timesRomanBold;

  // ── Colors ──────────────────────────────────────────────────────────────
  const deepNavy = rgb(0.04, 0.11, 0.28);
  const certNoRed = rgb(0.85, 0.15, 0.15); // Vibrant red matching the template "Certificate" header

  // ── 4. Certificate Number — Red text, top-left ──────────────────────────────
  const certNoText = params.membershipNumber;
  let certNoSize = 10.5;
  while (certNoSize > 7 && helveticaBold.widthOfTextAtSize(certNoText, certNoSize) > layout.certNo.maxWidth) {
    certNoSize -= 0.5;
  }
  page.drawText(certNoText, {
    x: layout.certNo.x,
    y: layout.certNo.y,
    size: certNoSize,
    font: helveticaBold,
    color: certNoRed,
  });

  // ── 5. QR Code — Top-left, below certificate number ─────────────────────────
  const targetVerificationUrl =
    params.verificationUrl ||
    generateVerificationUrl(params.verificationCode || params.membershipNumber);
  const qrDataUrl = await generateQrCodeDataUrl(targetVerificationUrl);
  const qrBase64 = qrDataUrl.replace(/^data:image\/png;base64,/, "");
  const qrBytes = Buffer.from(qrBase64, "base64");
  const qrImage = await pdfDoc.embedPng(qrBytes);
  page.drawImage(qrImage, {
    x: layout.qrCode.x,
    y: layout.qrCode.y,
    width: layout.qrCode.size,
    height: layout.qrCode.size,
  });

  // ── 6. Headshot Photo — Top-right (Full Member & Fellow only) ───────────────
  const isFullOrFellow =
    params.membershipCategory === "Fellow" ||
    params.membershipCategory === "Honorary Fellow" ||
    params.membershipCategory === "Full Member" ||
    params.membershipCategory === "Institutional Member";

  if (isFullOrFellow && layout.headshot) {
    try {
      let photoImg: any = null;

      // 6a. Attempt to load member headshot if provided
      if (params.photoUrl) {
        let photoBytes: Buffer | null = null;
        const cleanPhotoUrl = transformGoogleDriveUrl(params.photoUrl);

        if (cleanPhotoUrl.startsWith("data:")) {
          const base64Data = cleanPhotoUrl.split(",")[1];
          if (base64Data) photoBytes = Buffer.from(base64Data, "base64");
        } else if (cleanPhotoUrl.startsWith("http://") || cleanPhotoUrl.startsWith("https://")) {
          // Collect all potential candidate direct image URLs
          const driveIdMatch = (params.photoUrl + " " + cleanPhotoUrl).match(/(?:file\/d\/|\/d\/|[?&]id=)([a-zA-Z0-9_-]+)/);
          const candidateUrls: string[] = [];
          if (driveIdMatch && driveIdMatch[1]) {
            const id = driveIdMatch[1];
            candidateUrls.push(`https://drive.google.com/thumbnail?id=${id}&sz=w1000`);
            candidateUrls.push(`https://lh3.googleusercontent.com/d/${id}`);
            candidateUrls.push(`https://drive.google.com/uc?export=view&id=${id}`);
          } else {
            candidateUrls.push(cleanPhotoUrl);
          }

          for (const candUrl of candidateUrls) {
            try {
              const res = await fetch(candUrl, {
                signal: AbortSignal.timeout(8000),
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                  "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
                },
              });
              if (res.ok) {
                const cType = (res.headers.get("content-type") || "").toLowerCase();
                // Ensure we got an image, not an HTML error or redirect page
                if (!cType.includes("text/html")) {
                  const buf = Buffer.from(await res.arrayBuffer());
                  if (buf.length > 100) {
                    photoBytes = buf;
                    break;
                  }
                }
              }
            } catch (candErr) {
              console.warn(`Could not fetch photo from ${candUrl}:`, candErr);
            }
          }
        } else {
          // Local file or asset path
          try {
            const candidatePaths = [
              path.resolve(workspaceRoot, cleanPhotoUrl),
              path.resolve(workspaceRoot, "artifacts/api-server", cleanPhotoUrl),
              path.resolve(workspaceRoot, "artifacts/api-server/assets", cleanPhotoUrl),
              path.resolve(workspaceRoot, "assets", cleanPhotoUrl),
            ];
            for (const cand of candidatePaths) {
              try {
                photoBytes = await fs.readFile(cand);
                if (photoBytes && photoBytes.length > 0) break;
              } catch {
                continue;
              }
            }
          } catch (fileErr) {
            console.warn("Could not load local photo file:", cleanPhotoUrl, fileErr);
          }
        }

        if (photoBytes && photoBytes.length > 50) {
          try {
            // Compress and downscale headshot to ~35-50KB to keep PDF lightweight (< 250 KB)
            const optimizedBytes = optimizePhotoBuffer(photoBytes, 300, 360, 80);
            const isPng =
              photoBytes[0] === 0x89 &&
              photoBytes[1] === 0x50 &&
              photoBytes[2] === 0x4e &&
              photoBytes[3] === 0x47;

            if (isPng && photoBytes.length < 80_000) {
              try {
                const unpooledPng = new Uint8Array(
                  photoBytes.buffer.slice(photoBytes.byteOffset, photoBytes.byteOffset + photoBytes.byteLength)
                );
                photoImg = await pdfDoc.embedPng(unpooledPng);
              } catch (pngErr) {
                // fallback to jpg
              }
            }

            if (!photoImg) {
              try {
                photoImg = await pdfDoc.embedJpg(optimizedBytes);
              } catch (jpgErr) {
                try {
                  const unpooledBytes = new Uint8Array(
                    photoBytes.buffer.slice(photoBytes.byteOffset, photoBytes.byteOffset + photoBytes.byteLength)
                  );
                  const decoded = jpeg.decode(unpooledBytes, { useTArray: true });
                  const reEncoded = jpeg.encode(decoded, 80);
                  const cleanJpgBytes = new Uint8Array(
                    reEncoded.data.buffer.slice(
                      reEncoded.data.byteOffset,
                      reEncoded.data.byteOffset + reEncoded.data.byteLength
                    )
                  );
                  photoImg = await pdfDoc.embedJpg(cleanJpgBytes);
                } catch (transcodeErr) {
                  console.warn("Could not transcode JPEG with jpeg-js:", transcodeErr);
                }
              }
            }
          } catch (embedErr) {
            console.warn("Could not decode member photo bytes:", embedErr);
          }
        }
      }

      // 6b. Fallback: If no photo is provided or loading failed, use the official uploaded SPSP crest image
      if (!photoImg) {
        try {
          const crestBytes = await loadAsset("spsp_crest.png");
          if (crestBytes && crestBytes.length > 0) {
            const unpooledCrest = new Uint8Array(
              crestBytes.buffer.slice(
                crestBytes.byteOffset,
                crestBytes.byteOffset + crestBytes.byteLength
              )
            );
            photoImg = await pdfDoc.embedPng(unpooledCrest);
          }
        } catch (crestErr) {
          console.warn("Could not embed fallback SPSP crest image:", crestErr);
        }
      }

      // 6c. Render the image (either member headshot or official crest) inside the passport badge frame
      if (photoImg) {
        const hs = layout.headshot;

        // Draw clean white background card with gold border behind photo
        page.drawRectangle({
          x: hs.x - 2,
          y: hs.y - 2,
          width: hs.width + 4,
          height: hs.height + 4,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.76, 0.60, 0.30),
          borderWidth: 1,
        });

        // Draw member photo or crest
        page.drawImage(photoImg, {
          x: hs.x,
          y: hs.y,
          width: hs.width,
          height: hs.height,
        });
      }
    } catch (photoErr) {
      console.warn("Could not embed member headshot photo or crest:", photoErr);
    }
  }

  // ── 7. Member Full Name (+ "fspsp" for Fellow) ──────────────────────────────
  // SPSP certificates are strictly issued without personal titles or prefixes
  const cleanFullName = stripTitle(params.fullName) || params.fullName.trim();
  const nameFormatted = cleanFullName
    .split(" ")
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

  if (layout.isFellow) {
    const baseName = `${nameFormatted}, `;
    const postNominal = "fspsp";

    let calculatedSize = 31;
    const MIN_SIZE = 16;
    while (
      calculatedSize > MIN_SIZE &&
      (nameFont.widthOfTextAtSize(baseName, calculatedSize) + nameFont.widthOfTextAtSize(postNominal, calculatedSize)) > layout.name.maxWidth
    ) {
      calculatedSize -= 1;
    }

    const baseNameW = nameFont.widthOfTextAtSize(baseName, calculatedSize);
    const postNomW = nameFont.widthOfTextAtSize(postNominal, calculatedSize);
    const totalW = baseNameW + postNomW;
    const startX = CX - totalW / 2;

    // Draw Name in deep navy Black Kiyrand font
    page.drawText(baseName, {
      x: startX,
      y: layout.name.y,
      size: calculatedSize,
      font: nameFont,
      color: deepNavy,
    });

    // Draw "fspsp" in vibrant red Black Kiyrand font immediately after the comma
    page.drawText(postNominal, {
      x: startX + baseNameW,
      y: layout.name.y,
      size: calculatedSize,
      font: nameFont,
      color: certNoRed,
    });
  } else {
    // Full Member, Student, Associate: Centered name in deep navy
    let calculatedSize = 33;
    const MIN_SIZE = 16;
    while (calculatedSize > MIN_SIZE && nameFont.widthOfTextAtSize(nameFormatted, calculatedSize) > layout.name.maxWidth) {
      calculatedSize -= 1;
    }

    const nameW = nameFont.widthOfTextAtSize(nameFormatted, calculatedSize);
    page.drawText(nameFormatted, {
      x: CX - nameW / 2,
      y: layout.name.y,
      size: calculatedSize,
      font: nameFont,
      color: deepNavy,
    });
  }

  // ── 8. Date Components — "Dated this [day] Day of [month] 20[yr]" ──────────
  const { day, month, yearShort } = parseDateComponents(params.issueDate);
  const dateSize = 11;

  // Day number (e.g. 09) - centered over underline
  const dayW = helveticaBold.widthOfTextAtSize(day, dateSize);
  page.drawText(day, {
    x: layout.date.dayX - dayW / 2,
    y: layout.date.y,
    size: dateSize,
    font: helveticaBold,
    color: deepNavy,
  });

  // Month name (e.g. MARCH) - centered over underline
  const monthW = helveticaBold.widthOfTextAtSize(month, dateSize);
  page.drawText(month, {
    x: layout.date.monthX - monthW / 2,
    y: layout.date.y,
    size: dateSize,
    font: helveticaBold,
    color: deepNavy,
  });

  // Year 2 digits (e.g. 10) - centered over underline
  const yearW = helveticaBold.widthOfTextAtSize(yearShort, dateSize);
  page.drawText(yearShort, {
    x: layout.date.yearX - yearW / 2,
    y: layout.date.y,
    size: dateSize,
    font: helveticaBold,
    color: deepNavy,
  });

  // ── 9. Official Website URL Guarantee ───────────────────────────────────────
  // Cleanly masks any legacy "www.spssp.org.ng" and renders the correct official domain "www.spsp.org.ng"
  const websiteText = "www.spsp.org.ng";
  const websiteSize = 8.5;
  const websiteW = helveticaBold.widthOfTextAtSize(websiteText, websiteSize);
  const patchBg = layout.isFellow || params.membershipCategory === "Full Member"
    ? rgb(0.992, 0.984, 0.969)
    : rgb(0.957, 0.973, 0.902);

  page.drawRectangle({
    x: CX - 65,
    y: 28,
    width: 130,
    height: 16,
    color: patchBg,
  });

  page.drawText(websiteText, {
    x: CX - websiteW / 2,
    y: 31,
    size: websiteSize,
    font: helveticaBold,
    color: rgb(0, 80 / 255, 136 / 255),
  });

  const pdfBytes = await pdfDoc.save();
  return pdfBytes;
}
