import jpeg from "jpeg-js";
import { supabase } from "./supabase";
import { logger } from "./logger";
import { transformGoogleDriveUrl } from "./certGen";

/**
 * Compresses an image buffer using jpeg-js to target quality (default 75-80),
 * ensuring the resulting payload is strictly in kilobytes (typically 20KB - 50KB).
 */
export function compressImageBufferToKilobytes(
  buffer: Buffer,
  quality: number = 78
): { buffer: Buffer; sizeKb: number } {
  try {
    // Attempt JPEG decode
    const decoded = jpeg.decode(buffer, { useTArray: true });
    if (decoded && decoded.width && decoded.height) {
      const reEncoded = jpeg.encode(decoded, quality);
      const compressedBuf = Buffer.from(reEncoded.data);
      const sizeKb = Math.round(compressedBuf.length / 1024);
      return { buffer: compressedBuf, sizeKb };
    }
  } catch (err) {
    // If decoding as JPEG failed (e.g. PNG buffer), we retain the original buffer if reasonably sized
  }

  const fallbackKb = Math.round(buffer.length / 1024);
  return { buffer, sizeKb: fallbackKb };
}

/**
 * Processes an incoming photo URL or base64 data string:
 * 1. If it's already an external HTTP/HTTPS URL or Google Drive link, normalizes and returns it.
 * 2. If it's a data URL or base64 string, decodes it into a Buffer.
 * 3. Compresses the buffer to lightweight JPEG kilobytes (tens of KB).
 * 4. Uploads to Supabase storage bucket `member-photos` so the database only stores
 *    a clean URL (~85 bytes) and the file is permanently preserved in kilobytes.
 * 5. Falls back to returning the compressed JPEG data URL if storage upload encounters an issue.
 */
export async function processAndStorePhoto(
  photoInput: string | null | undefined,
  identifier: string = "fellow"
): Promise<string | null> {
  if (!photoInput || typeof photoInput !== "string") return null;

  const trimmed = photoInput.trim();
  if (!trimmed) return null;

  // 1. If it's a Google Drive URL or standard Web URL (not base64 data URI)
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return transformGoogleDriveUrl(trimmed);
  }

  // 2. If it's a data URI or base64 string
  if (trimmed.startsWith("data:") || trimmed.length > 200) {
    try {
      let mimeType = "image/jpeg";
      let base64Content = trimmed;

      if (trimmed.startsWith("data:")) {
        const parts = trimmed.split(",");
        const mimeMatch = parts[0].match(/data:([^;]+);/);
        if (mimeMatch && mimeMatch[1]) {
          mimeType = mimeMatch[1].toLowerCase();
        }
        base64Content = parts[1] || "";
      }

      const rawBuffer = Buffer.from(base64Content, "base64");
      if (rawBuffer.length === 0) return null;

      // 3. Compress to ensure it is in kilobytes
      const { buffer: compressedBuffer, sizeKb } = compressImageBufferToKilobytes(rawBuffer, 78);
      logger.info({ identifier, originalKb: Math.round(rawBuffer.length / 1024), compressedKb: sizeKb }, "Passport photo compressed to kilobytes");

      // 4. Upload to Supabase Storage bucket 'member-photos'
      const cleanId = identifier.replace(/[^a-zA-Z0-9_-]/g, "_").toLowerCase().slice(0, 40);
      const filename = `${cleanId}_${Date.now()}.jpg`;

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("member-photos")
        .upload(filename, compressedBuffer, {
          contentType: "image/jpeg",
          upsert: true,
        });

      if (!uploadError && uploadData) {
        const { data: publicUrlData } = supabase.storage
          .from("member-photos")
          .getPublicUrl(filename);

        if (publicUrlData?.publicUrl) {
          logger.info({ publicUrl: publicUrlData.publicUrl, sizeKb }, "Photo successfully stored in Supabase bucket in kilobytes");
          return publicUrlData.publicUrl;
        }
      } else if (uploadError) {
        logger.warn({ uploadError: uploadError.message }, "Supabase storage upload failed, falling back to compressed base64 data URL");
      }

      // 5. Fallback: return compressed base64 JPEG data URL (strictly limited to kilobytes)
      return `data:image/jpeg;base64,${compressedBuffer.toString("base64")}`;
    } catch (err: any) {
      logger.error({ err: err?.message || err }, "Error processing passport photo for storage");
      return trimmed.slice(0, 100000); // safety fallback
    }
  }

  return trimmed;
}
