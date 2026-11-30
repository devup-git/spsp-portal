import { supabase } from "./supabase";
import { logger } from "./logger";
import { CATEGORY_CODES } from "./certGen";
import { fetchAllRows, quotePostgrestValue } from "./supabaseQuery";

/**
 * Checks whether a serial is already occupied in certificates (either by
 * membership_number or verification_code) and advances sequentially until
 * a completely free serial is found.
 */
async function ensureSerialNotTaken(
  categoryCode: string,
  year: number,
  startSerial: number,
): Promise<number> {
  let serial = startSerial;

  for (let attempt = 0; attempt < 500; attempt++) {
    const p3 = String(serial).padStart(3, "0");
    const p4 = String(serial).padStart(4, "0");
    const mem3 = `SPSP/${categoryCode}/${year}/${p3}`;
    const mem4 = `SPSP/${categoryCode}/${year}/${p4}`;
    const ver = `SPSP-${categoryCode}-${year}-${p4}`;

    const { data, error } = await supabase
      .from("certificates")
      .select("id")
      .or(
        `membership_number.eq.${quotePostgrestValue(mem3)},` +
        `membership_number.eq.${quotePostgrestValue(mem4)},` +
        `verification_code.eq.${quotePostgrestValue(ver)}`,
      )
      .limit(1);

    if (error) {
      logger.warn({ error: error.message }, "Warning while ensuring serial is not taken");
      return serial;
    }

    if (!data || data.length === 0) {
      return serial;
    }

    logger.warn(
      { serial, categoryCode, year },
      "Serial collision detected against existing certificates, advancing to next serial",
    );
    serial++;
  }

  return serial;
}

/**
 * Computes the maximum occupied serial number for a categoryCode + year across
 * all matching rows (paginated past PostgREST's 1,000-row limit).
 */
async function getMaxSerialByCode(categoryCode: string, year: number): Promise<number> {
  const vcPattern = `SPSP-${categoryCode}-${year}-%`;
  const mnPattern = `SPSP/${categoryCode}/${year}/%`;

  const rows = await fetchAllRows<{ verification_code: string | null; membership_number: string | null }>(
    (from, to) =>
      supabase
        .from("certificates")
        .select("verification_code, membership_number")
        .or(`verification_code.like.${quotePostgrestValue(vcPattern)},membership_number.like.${quotePostgrestValue(mnPattern)}`)
        .range(from, to),
  );

  let maxSerial = 0;
  for (const row of rows) {
    if (row.verification_code) {
      const parts = row.verification_code.split("-");
      const parsed = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(parsed) && parsed > maxSerial) {
        maxSerial = parsed;
      }
    }
    if (row.membership_number) {
      const parts = row.membership_number.split("/");
      const parsed = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(parsed) && parsed > maxSerial) {
        maxSerial = parsed;
      }
    }
  }

  return maxSerial;
}

/**
 * Generates the next sequential certificate serial number for a category and year.
 * Uses the atomic PostgreSQL function `next_certificate_serial` with transaction
 * advisory lock to prevent race conditions, plus application-level uniqueness verification.
 */
export async function getNextSerial(category: string, year: number): Promise<number> {
  const categoryCode = CATEGORY_CODES[category] ?? "MB";
  let candidateSerial: number;

  try {
    const { data: rpcSerial, error: rpcErr } = await supabase.rpc("next_certificate_serial", {
      p_category_code: categoryCode,
      p_year: year,
    });

    if (!rpcErr && typeof rpcSerial === "number") {
      candidateSerial = rpcSerial;
    } else {
      if (rpcErr) {
        logger.warn({ err: rpcErr.message }, "next_certificate_serial RPC returned error, using fallback query");
      }
      candidateSerial = (await getMaxSerialByCode(categoryCode, year)) + 1;
    }
  } catch (err: any) {
    logger.warn({ err: err?.message || err }, "next_certificate_serial RPC call failed, using fallback query");
    candidateSerial = (await getMaxSerialByCode(categoryCode, year)) + 1;
  }

  return ensureSerialNotTaken(categoryCode, year, candidateSerial);
}

/**
 * Reserves a batch of N sequential serial numbers atomically.
 * Returns the FIRST serial in the range. Caller uses firstSerial..firstSerial+count-1.
 */
export async function getNextSerialBatch(
  category: string,
  year: number,
  count: number,
): Promise<number> {
  if (count <= 0) throw new Error("Batch count must be positive");
  if (count === 1) return getNextSerial(category, year);

  const categoryCode = CATEGORY_CODES[category] ?? "MB";
  let firstSerial: number;

  try {
    const { data: rpcSerial, error: rpcErr } = await supabase.rpc("next_certificate_serial_batch", {
      p_category_code: categoryCode,
      p_year: year,
      p_count: count,
    });

    if (!rpcErr && typeof rpcSerial === "number") {
      firstSerial = rpcSerial;
    } else {
      if (rpcErr) {
        logger.warn({ err: rpcErr.message }, "next_certificate_serial_batch RPC returned error, using fallback");
      }
      firstSerial = (await getMaxSerialByCode(categoryCode, year)) + 1;
    }
  } catch (err: any) {
    logger.warn({ err: err?.message || err }, "next_certificate_serial_batch RPC call failed, using fallback");
    firstSerial = (await getMaxSerialByCode(categoryCode, year)) + 1;
  }

  return ensureSerialNotTaken(categoryCode, year, firstSerial);
}

/**
 * Returns the current maximum serial number for a given category and year.
 */
export async function getCurrentMaxSerial(category: string, year: number): Promise<number> {
  const categoryCode = CATEGORY_CODES[category] ?? "MB";
  try {
    return await getMaxSerialByCode(categoryCode, year);
  } catch (err: any) {
    logger.error({ err }, "Failed to get max serial from Supabase");
    throw new Error(`Failed to determine max serial: ${err?.message || err}`);
  }
}
