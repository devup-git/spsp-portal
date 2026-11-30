import { Router, type IRouter } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { verificationRateLimiter } from "../middlewares/rateLimit";
import { getPhotoStore } from "../lib/dataStore";
import { quotePostgrestValue, buildSafeIlikePattern } from "../lib/supabaseQuery";

const router: IRouter = Router();

function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-]+/g, "")
    .replace(/\-\-+/g, "-");
}

class BoundedLRUCache<K, V> {
  private max: number;
  private map: Map<K, V>;

  constructor(max = 1000) {
    this.max = max;
    this.map = new Map<K, V>();
  }

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.max) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }
}

let cachedPhotoStore: Record<string, string> = {};
let lastPhotoFetch = 0;
const PHOTO_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function refreshPhotoStoreIfNeeded(): Promise<void> {
  const now = Date.now();
  if (now - lastPhotoFetch > PHOTO_CACHE_TTL || Object.keys(cachedPhotoStore).length === 0) {
    try {
      cachedPhotoStore = await getPhotoStore();
      lastPhotoFetch = now;
    } catch {}
  }
}

// Initial fetch and 5-min interval
refreshPhotoStoreIfNeeded().catch(() => {});
const verifyPhotoTimer = setInterval(() => {
  refreshPhotoStoreIfNeeded().catch(() => {});
}, PHOTO_CACHE_TTL);
if (verifyPhotoTimer.unref) {
  verifyPhotoTimer.unref();
}

const verifyCache = new BoundedLRUCache<string, { data: any; timestamp: number }>(1000);
const VERIFY_CACHE_TTL = 60 * 1000; // 60 seconds

// GET /verify/*codeOrSlug — public endpoint (rate-limited)
router.get(["/verify/*codeOrSlug", "/verify"], verificationRateLimiter, async (req, res): Promise<void> => {
  const rawParam = req.params.codeOrSlug || req.query.code || req.query.q || req.query.id || "";
  const joined = Array.isArray(rawParam) ? rawParam.join("/") : String(rawParam);
  const queryParam = decodeURIComponent(joined).trim();

  if (!queryParam) {
    res.status(400).json({ error: "Verification identifier is required", found: false, certificate: null });
    return;
  }

  const cacheKey = queryParam.toLowerCase();
  const cached = verifyCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < VERIFY_CACHE_TTL) {
    res.json(cached.data);
    return;
  }

  try {
    // 1. Try case-insensitive match by verification_code
    let { data: rows, error } = await supabase
      .from("certificates")
      .select("*")
      .ilike("verification_code", queryParam);

    if (error) throw error;

    // 2. If not found, try matching by membership_number or hyphenated/slashed variations
    if (!rows || rows.length === 0) {
      const slashNumber = queryParam.replace(/-/g, "/");
      const hyphenNumber = queryParam.replace(/\//g, "-");
      const qOrig = quotePostgrestValue(queryParam);
      const qSlash = quotePostgrestValue(slashNumber);
      const qHyphen = quotePostgrestValue(hyphenNumber);
      const { data: numRows, error: numError } = await supabase
        .from("certificates")
        .select("*")
        .or(
          `verification_code.ilike.${qHyphen},` +
          `membership_number.ilike.${qOrig},` +
          `membership_number.ilike.${qSlash},` +
          `membership_number.ilike.${qHyphen}`
        );

      if (!numError && numRows && numRows.length > 0) {
        rows = numRows;
      }
    }

    // 3. If still not found, try matching by member name
    if (!rows || rows.length === 0) {
      const nameGuess = queryParam.replace(/-/g, " ").replace(/_/g, " ").trim();
      const { data: nameRows, error: nameError } = await supabase
        .from("certificates")
        .select("*")
        .ilike("full_name", `%${nameGuess}%`)
        .limit(1);

      if (!nameError && nameRows && nameRows.length > 0) {
        rows = nameRows;
      }
    }

    if (!rows || rows.length === 0) {
      // 4. Fallback: check conference participants table for unified verification
      const qCode = quotePostgrestValue(queryParam);
      const qName = buildSafeIlikePattern(queryParam);
      const { data: confRows, error: confErr } = await supabase
        .from("conference_participants")
        .select("*")
        .or(`verification_code.ilike.${qCode},full_name.ilike.${qName}`)
        .limit(1);

      if (!confErr && confRows && confRows.length > 0) {
        const conf = confRows[0];
        const payload = {
          found: true,
          isConference: true,
          type: "conference",
          participant: {
            id: conf.id,
            fullName: conf.full_name,
            paperTitle: conf.paper_title,
            institution: conf.institution,
            verificationCode: conf.verification_code,
            verificationUrl: conf.verification_url,
            pdfUrl: conf.pdf_url,
            status: conf.status,
          },
          conferenceRedirectUrl: `/conference/verify/${encodeURIComponent(conf.verification_code)}`,
        };
        verifyCache.set(cacheKey, { data: payload, timestamp: Date.now() });
        res.json(payload);
        return;
      }

      res.status(404).json({ error: "Certificate not found", found: false, certificate: null });
      return;
    }

    const cert = rows[0];
    const memberSlug = slugify(cert.full_name);
    const photoUrl = cachedPhotoStore[cert.verification_code] || cachedPhotoStore[cert.id] || (cert as any).photo_url || null;

    const payload = {
      found: true,
      certificate: {
        id: cert.id,
        fullName: cert.full_name,
        membershipNumber: cert.membership_number,
        membershipCategory: cert.membership_category,
        admissionDate: cert.admission_date ?? null,
        issueDate: cert.issue_date,
        expiryDate: cert.expiry_date ?? null,
        verificationCode: cert.verification_code,
        verificationUrl: cert.verification_url,
        memberSlug,
        vanityUrl: `/member/${memberSlug}`,
        pdfUrl: cert.pdf_url ?? null,
        photoUrl,
        status: cert.status,
        createdAt: cert.created_at ? new Date(cert.created_at).toISOString() : null,
        updatedAt: cert.updated_at ? new Date(cert.updated_at).toISOString() : null,
      },
    };

    verifyCache.set(cacheKey, { data: payload, timestamp: Date.now() });
    if (cert.verification_code) {
      verifyCache.set(cert.verification_code.toLowerCase(), { data: payload, timestamp: Date.now() });
    }
    if (cert.membership_number) {
      verifyCache.set(cert.membership_number.toLowerCase(), { data: payload, timestamp: Date.now() });
      verifyCache.set(cert.membership_number.replace(/\//g, "-").toLowerCase(), { data: payload, timestamp: Date.now() });
    }

    res.json(payload);
  } catch (err: any) {
    logger.error({ err, queryParam }, "Error verifying certificate");
    res.status(500).json({ error: err.message || "Failed to verify certificate" });
  }
});

export default router;
