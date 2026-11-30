import { Router } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";

const router = Router();

// ── GET /storage/stats — Real-time storage stats and breakdown ────────────────
router.get("/storage/stats", requireAdmin, async (_req, res): Promise<void> => {
  try {
    const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
    if (bErr) throw bErr;

    const bucketStats = [];
    let totalSizeBytes = 0;
    let totalFileCount = 0;

    for (const b of buckets || []) {
      const { data: files, error: fErr } = await supabase.storage.from(b.name).list("", {
        limit: 1000,
        sortBy: { column: "created_at", order: "desc" },
      });

      if (fErr) continue;

      let bSize = 0;
      let pdfCount = 0;
      let pdfSize = 0;
      let receiptCount = 0;
      let otherCount = 0;

      for (const f of files || []) {
        const size = (f.metadata as any)?.size || 0;
        bSize += size;
        if (f.name.endsWith(".pdf")) {
          pdfCount++;
          pdfSize += size;
        } else if (f.name.includes("receipt")) {
          receiptCount++;
        } else {
          otherCount++;
        }
      }

      totalSizeBytes += bSize;
      totalFileCount += (files || []).length;

      bucketStats.push({
        id: b.id,
        name: b.name,
        public: b.public,
        fileCount: (files || []).length,
        totalSizeBytes: bSize,
        totalSizeFormatted: `${(bSize / (1024 * 1024)).toFixed(2)} MB`,
        pdfFiles: {
          count: pdfCount,
          sizeFormatted: `${(pdfSize / (1024 * 1024)).toFixed(2)} MB`,
        },
        receiptFilesCount: receiptCount,
        otherFilesCount: otherCount,
      });
    }

    res.json({
      totalFileCount,
      totalSizeBytes,
      totalSizeFormatted: `${(totalSizeBytes / (1024 * 1024)).toFixed(2)} MB`,
      supabaseQuotaLimit: "1000.00 MB (1 GB)",
      usagePercent: `${((totalSizeBytes / (1024 * 1024 * 1024)) * 100).toFixed(2)}%`,
      status: totalSizeBytes > 800 * 1024 * 1024 ? "warning" : "healthy",
      buckets: bucketStats,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching storage stats");
    res.status(500).json({ error: err.message || "Failed to fetch storage stats" });
  }
});

// ── POST /storage/clean-redundant-pdfs — Purge cached static PDFs ────────────
router.post("/storage/clean-redundant-pdfs", requireAdmin, async (_req, res): Promise<void> => {
  try {
    const { data: files, error } = await supabase.storage.from("certificates").list("", {
      limit: 1000,
    });

    if (error) throw error;

    // Only target cached static PDFs. Strictly PRESERVE receipts, templates, JSON, etc.
    const pdfFiles = (files || []).filter(
      (f) =>
        f.name.endsWith(".pdf") &&
        !f.name.startsWith("receipts/") &&
        !f.name.startsWith("templates/")
    );

    if (pdfFiles.length === 0) {
      res.json({
        success: true,
        message: "Storage is already optimized. No redundant cached PDF files found.",
        deletedCount: 0,
        reclaimedBytes: 0,
        reclaimedMb: "0.00 MB",
      });
      return;
    }

    const fileNamesToDelete = pdfFiles.map((f) => f.name);
    let totalReclaimedBytes = 0;
    for (const f of pdfFiles) {
      totalReclaimedBytes += (f.metadata as any)?.size || 0;
    }

    // Delete in batches of 100
    const batchSize = 100;
    let deletedCount = 0;
    for (let i = 0; i < fileNamesToDelete.length; i += batchSize) {
      const batch = fileNamesToDelete.slice(i, i + batchSize);
      const { error: delErr } = await supabase.storage.from("certificates").remove(batch);
      if (delErr) {
        logger.error({ delErr, batch }, "Failed to delete storage batch");
      } else {
        deletedCount += batch.length;
      }
    }

    res.json({
      success: true,
      message: `Cleaned up ${deletedCount} redundant cached PDF files, reclaiming ${(
        totalReclaimedBytes /
        (1024 * 1024)
      ).toFixed(2)} MB of Supabase storage quota.`,
      deletedCount,
      reclaimedBytes: totalReclaimedBytes,
      reclaimedMb: `${(totalReclaimedBytes / (1024 * 1024)).toFixed(2)} MB`,
    });
  } catch (err: any) {
    logger.error({ err }, "Error cleaning storage");
    res.status(500).json({ error: err.message || "Failed to clean storage" });
  }
});

export default router;
