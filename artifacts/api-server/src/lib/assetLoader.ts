import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { supabase } from "./supabase";
import { logger } from "./logger";

// In-memory cache to prevent redundant disk I/O or network requests
const _assetCache = new Map<string, Buffer>();

/**
 * Loads an asset file (image, font, template) by filename.
 * Searches local filesystem paths first, then falls back to Supabase storage.
 */
export async function loadAsset(filename: string): Promise<Buffer> {
  const cleanFilename = path.basename(filename);

  if (_assetCache.has(cleanFilename)) {
    return _assetCache.get(cleanFilename)!;
  }

  // 1. Try local disk candidate paths
  const candidateDirs = [
    path.resolve(process.cwd(), "artifacts/api-server/assets"),
    path.resolve(process.cwd(), "artifacts/api-server/dist/assets"),
    path.resolve(process.cwd(), "api/assets"),
    path.resolve(process.cwd(), "assets"),
    path.resolve(process.cwd(), "attached_assets"),
    typeof __dirname !== "undefined" ? path.resolve(__dirname, "assets") : null,
    typeof __dirname !== "undefined" ? path.resolve(__dirname, "../assets") : null,
    typeof __dirname !== "undefined" ? path.resolve(__dirname, "../../artifacts/api-server/assets") : null,
    typeof __dirname !== "undefined" ? path.resolve(__dirname, "../../api/assets") : null,
  ].filter(Boolean) as string[];

  for (const dir of candidateDirs) {
    const fullPath = path.resolve(dir, cleanFilename);
    if (fsSync.existsSync(fullPath)) {
      try {
        const buf = await fs.readFile(fullPath);
        if (buf && buf.length > 0) {
          _assetCache.set(cleanFilename, buf);
          return buf;
        }
      } catch (e) {
        // Continue to next candidate
      }
    }
  }

  // 2. Cloud Fallback: Download from Supabase Storage 'certificates/templates/'
  try {
    const storagePath = `templates/${cleanFilename}`;
    logger.info({ cleanFilename, storagePath }, "Asset not found on disk, fetching from Supabase storage");
    
    const { data: blob, error } = await supabase.storage
      .from("certificates")
      .download(storagePath);

    if (error || !blob) {
      throw new Error(`Supabase download failed: ${error?.message || "empty blob"}`);
    }

    const arrayBuffer = await blob.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    if (buf && buf.length > 0) {
      _assetCache.set(cleanFilename, buf);
      logger.info({ cleanFilename, bytes: buf.length }, "Asset loaded and cached from Supabase storage");
      return buf;
    }
  } catch (cloudErr: any) {
    logger.error({ cloudErr, cleanFilename }, "Failed to fetch asset from Supabase storage fallback");
  }

  throw new Error(`Asset not found: ${cleanFilename} (checked local disk and Supabase storage)`);
}
