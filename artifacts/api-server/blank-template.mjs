/**
 * Blanks out the 5 dynamic text areas in the certificate template PNG,
 * creating a truly clean template for the PDF generator using selective inpainting.
 */
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const sharp = require("./_temp_sharp/node_modules/sharp");
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(__dirname, "./assets/certificate_template.png");
const DST = path.resolve(__dirname, "./assets/certificate_template_clean.png");

// FINAL precise dynamic mask areas (1600x1131 pixels, top-left origin)
const BLANK_AREAS = [
  // 1. Certificate Number value (red string) - from y 128 to 160
  { left: 1080, top: 128, width: 270, height: 35 },
  // 2. Member Name (large script) - from y 520 to 640
  { left: 195, top: 520, width: 1150, height: 120 },
  // 3. Category ("FULL MEMBER" only) - from y 715 to 748
  { left: 350, top: 715, width: 840, height: 35 },
  // 4. Date value ("4th June, 2026" only) - from y 835 to 867
  { left: 500, top: 835, width: 540, height: 32 },
  // 5. QR Code image area - from y 65 to 260
  { left: 1318, top: 65, width: 195, height: 195 }
];

async function run() {
  console.log("Loading template:", SRC);
  const image = sharp(SRC);
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  console.log("Template size: " + width + "x" + height + " channels: " + channels);

  // Copy raw pixel buffer to modify
  const outData = Buffer.from(data);

  // Inpaint helper for a bounding box
  function inpaintBox(box, isQr = false) {
    const { left, top, width: w, height: h } = box;

    // For QR code, it's a solid block. Fill it with average background color
    if (isQr) {
      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let x = left - 10; x < left; x++) {
        for (let y = top; y < top + h; y++) {
          const idx = (y * width + x) * channels;
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
          count++;
        }
      }
      const avgR = Math.round(sumR / count);
      const avgG = Math.round(sumG / count);
      const avgB = Math.round(sumB / count);

      for (let y = top; y < top + h; y++) {
        for (let x = left; x < left + w; x++) {
          const idx = (y * width + x) * channels;
          outData[idx] = avgR;
          outData[idx + 1] = avgG;
          outData[idx + 2] = avgB;
        }
      }
      return;
    }

    // Identify text pixels using luminance threshold (below 246)
    const isTextRaw = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pxIdx = ((top + y) * width + (left + x)) * channels;
        const r = data[pxIdx];
        const g = data[pxIdx + 1];
        const b = data[pxIdx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        const isRedText = r > 150 && g < 120 && b < 120;
        if (lum < 246 || isRedText) {
          isTextRaw[y * w + x] = 1;
        }
      }
    }

    // Dilate the mask by 3 pixels to capture all anti-aliasing
    const isText = new Uint8Array(w * h);
    const dilateDist = 3;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isTextRaw[y * w + x] === 1) {
          for (let dy = -dilateDist; dy <= dilateDist; dy++) {
            for (let dx = -dilateDist; dx <= dilateDist; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                isText[ny * w + nx] = 1;
              }
            }
          }
        }
      }
    }

    // Replace text pixels with the nearest non-text pixel color
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isText[y * w + x] === 0) continue;

        let found = false;
        let rSearch = 1;
        const maxSearch = 40;

        while (rSearch < maxSearch && !found) {
          for (let dy = -rSearch; dy <= rSearch; dy++) {
            for (let dx = -rSearch; dx <= rSearch; dx++) {
              if (Math.abs(dx) !== rSearch && Math.abs(dy) !== rSearch) continue;

              const nx = x + dx;
              const ny = y + dy;

              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                if (isText[ny * w + nx] === 0) {
                  const srcIdx = ((top + ny) * width + (left + nx)) * channels;
                  const dstIdx = ((top + y) * width + (left + x)) * channels;
                  outData[dstIdx] = data[srcIdx];
                  outData[dstIdx + 1] = data[srcIdx + 1];
                  outData[dstIdx + 2] = data[srcIdx + 2];
                  found = true;
                  break;
                }
              } else {
                const globalX = left + nx;
                const globalY = top + ny;
                if (globalX >= 0 && globalX < width && globalY >= 0 && globalY < height) {
                  const srcIdx = (globalY * width + globalX) * channels;
                  const dstIdx = ((top + y) * width + (left + x)) * channels;
                  outData[dstIdx] = data[srcIdx];
                  outData[dstIdx + 1] = data[srcIdx + 1];
                  outData[dstIdx + 2] = data[srcIdx + 2];
                  found = true;
                  break;
                }
              }
            }
            if (found) break;
          }
          rSearch++;
        }
      }
    }
  }

  // Inpaint each box
  inpaintBox(BLANK_AREAS[0]); // Cert No
  inpaintBox(BLANK_AREAS[1]); // Name
  inpaintBox(BLANK_AREAS[2]); // Category
  inpaintBox(BLANK_AREAS[3]); // Date
  inpaintBox(BLANK_AREAS[4], true); // QR Code

  // Write out the result
  await sharp(outData, { raw: { width, height, channels } })
    .png()
    .toFile(DST);

  console.log("Clean template saved to:", DST);
}

run().catch(console.error);
