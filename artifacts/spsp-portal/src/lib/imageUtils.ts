/**
 * Image URL normalization and transformation utilities for SPSP Certificate Portal.
 * Handles Google Drive, Dropbox, OneDrive, Postimages, Imgur, direct image links, and data URLs.
 */

/**
 * Extracts Google Drive file ID from any format:
 * - https://drive.google.com/file/d/FILE_ID/view?usp=sharing
 * - https://drive.google.com/file/d/FILE_ID
 * - https://drive.google.com/open?id=FILE_ID
 * - https://drive.google.com/uc?id=FILE_ID
 * - https://drive.google.com/thumbnail?id=FILE_ID
 * - https://lh3.googleusercontent.com/d/FILE_ID
 */
export function extractGoogleDriveId(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();

  // Match /file/d/{id} or /d/{id}
  const fileDMatch = trimmed.match(/(?:\/file\/d\/|\/d\/)([a-zA-Z0-9_-]+)/);
  if (fileDMatch && fileDMatch[1]) return fileDMatch[1];

  // Match ?id={id} or &id={id}
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch && idMatch[1]) return idMatch[1];

  // Match /open?id={id}
  const openMatch = trimmed.match(/\/open\?id=([a-zA-Z0-9_-]+)/);
  if (openMatch && openMatch[1]) return openMatch[1];

  return null;
}

/**
 * Normalizes any image URL (Google Drive, Dropbox, OneDrive, etc.)
 * into a directly streamable image URL that renders inside <img /> tags.
 */
export function normalizeImageUrl(url: string | null | undefined): string {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) return "";

  // Base64 data URLs are already directly renderable
  if (trimmed.startsWith("data:image/")) return trimmed;

  // Google Drive URLs: transform to direct thumbnail stream
  const driveId = extractGoogleDriveId(trimmed);
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`;
  }

  // Dropbox URLs: convert dl=0 to raw=1 for direct binary stream
  if (trimmed.includes("dropbox.com")) {
    if (trimmed.includes("dl=0")) {
      return trimmed.replace("dl=0", "raw=1");
    }
    if (!trimmed.includes("raw=1") && !trimmed.includes("dl=1")) {
      return trimmed.includes("?") ? `${trimmed}&raw=1` : `${trimmed}?raw=1`;
    }
    return trimmed;
  }

  // OneDrive URLs: add download=1
  if (trimmed.includes("1drv.ms") || trimmed.includes("onedrive.live.com")) {
    if (!trimmed.includes("download=1")) {
      return trimmed.includes("?") ? `${trimmed}&download=1` : `${trimmed}?download=1`;
    }
    return trimmed;
  }

  // Imgur page links: transform imgur.com/{id} to i.imgur.com/{id}.jpg
  const imgurMatch = trimmed.match(/^https?:\/\/imgur\.com\/([a-zA-Z0-9]+)$/);
  if (imgurMatch && imgurMatch[1]) {
    return `https://i.imgur.com/${imgurMatch[1]}.jpg`;
  }

  return trimmed;
}

/**
 * Returns an alternate URL if the primary Google Drive thumbnail fails to load.
 */
export function getAlternateImageUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const driveId = extractGoogleDriveId(url);
  if (!driveId) return null;

  if (url.includes("thumbnail")) {
    return `https://lh3.googleusercontent.com/d/${driveId}`;
  }
  return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`;
}
