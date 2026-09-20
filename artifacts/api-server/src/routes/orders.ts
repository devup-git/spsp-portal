import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";
import { requireAuth } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import {
  getHardcopyOrders,
  getHardcopyOrderById,
  createHardcopyOrder,
  updateHardcopyOrder,
  deleteHardcopyOrder,
  type HardcopyOrder,
} from "../lib/dataStore";

import { supabase } from "../lib/supabase";

const router: IRouter = Router();

// ─────────────────────────────────────────────────────────────────────────────
// HARDCOPY CERTIFICATE DISPATCH ORDERS ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────────

// POST /orders/hardcopy — Public / Member Order Request
router.post("/orders/hardcopy", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const {
      certificateId,
      verificationCode,
      membershipNumber,
      recipientName,
      category,
      deliveryAddress,
      city,
      state,
      phone,
      deliveryNotes,
      receiptUrl,
    } = req.body;

    if (!recipientName || !deliveryAddress || !city || !state || !phone) {
      res.status(400).json({ error: "Recipient Name, Delivery Address, City, State, and Phone Number are required." });
      return;
    }

    let receiptLink = receiptUrl || null;
    if (receiptUrl && typeof receiptUrl === "string" && receiptUrl.startsWith("data:")) {
      try {
        const matches = receiptUrl.match(/^data:([A-Za-z0-9\-+\/]+);base64,(.+)$/);
        if (matches && matches[2]) {
          const mime = matches[1];
          const ext = mime.includes("pdf") ? "pdf" : (mime.includes("jpeg") || mime.includes("jpg")) ? "jpg" : "png";
          const receiptBuf = Buffer.from(matches[2], "base64");
          const safeCode = (verificationCode || "order").replace(/[^a-zA-Z0-9_-]/g, "_");
          const receiptFilename = `receipts/${safeCode}_${Date.now()}.${ext}`;
          const { error: upErr } = await supabase.storage
            .from("certificates")
            .upload(receiptFilename, receiptBuf, { contentType: mime, upsert: true });
          if (!upErr) {
            receiptLink = `/api/orders/receipt/${encodeURIComponent(receiptFilename.replace(/^receipts\//, ""))}`;
          } else {
            logger.error({ upErr }, "Could not upload receipt to Supabase storage");
          }
        }
      } catch (rErr) {
        logger.warn({ rErr }, "Could not upload receipt to storage");
      }
    }

    // Default paymentStatus to "pending_verification" so public orders require admin verification
    const newOrder = await createHardcopyOrder({
      certificateId: certificateId || null,
      verificationCode: verificationCode || null,
      membershipNumber: membershipNumber || null,
      recipientName: recipientName.trim(),
      category: category || "Member",
      deliveryAddress: deliveryAddress.trim(),
      city: city.trim(),
      state: state.trim(),
      phone: phone.trim(),
      deliveryNotes: deliveryNotes ? deliveryNotes.trim() : null,
      receiptUrl: receiptLink,
      fee: 50000,
      paymentStatus: "pending_verification",
      dispatchStatus: "pending",
      courierName: null,
      trackingNumber: null,
    });

    logger.info({ id: newOrder.id, recipientName: newOrder.recipientName, state: newOrder.state }, "New hardcopy certificate order placed");
    res.status(201).json({
      success: true,
      message: "Hardcopy certificate order received successfully. Payment is pending Secretariat verification.",
      order: newOrder,
    });
  } catch (err: any) {
    logger.error({ err }, "Error placing hardcopy order");
    res.status(500).json({ error: err.message || "Failed to place hardcopy order" });
  }
});

// GET /orders/hardcopy — Admin Listing
router.get("/orders/hardcopy", requireAuth, async (req, res): Promise<void> => {
  try {
    const { status, search } = req.query;
    let orders = await getHardcopyOrders();

    if (status && status !== "all") {
      orders = orders.filter((o) => o.dispatchStatus === status);
    }
    if (search) {
      const q = String(search).toLowerCase();
      orders = orders.filter(
        (o) =>
          o.recipientName.toLowerCase().includes(q) ||
          (o.membershipNumber && o.membershipNumber.toLowerCase().includes(q)) ||
          o.city.toLowerCase().includes(q) ||
          o.state.toLowerCase().includes(q) ||
          o.phone.includes(q)
      );
    }

    res.json({
      orders,
      total: orders.length,
      pendingCount: orders.filter((o) => o.dispatchStatus === "pending").length,
      processingCount: orders.filter((o) => o.dispatchStatus === "processing").length,
      dispatchedCount: orders.filter((o) => o.dispatchStatus === "dispatched").length,
      deliveredCount: orders.filter((o) => o.dispatchStatus === "delivered").length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching hardcopy orders");
    res.status(500).json({ error: err.message || "Failed to fetch orders" });
  }
});

// PATCH /orders/hardcopy/:id — Admin Updates Order Dispatch Status
router.patch("/orders/hardcopy/:id", requireAuth, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;
    const { dispatchStatus, courierName, trackingNumber, paymentStatus } = req.body;

    const existing = await getHardcopyOrderById(id);
    if (!existing) {
      res.status(404).json({ error: "Hardcopy order not found" });
      return;
    }

    // Hard copy orders are permanently deleted when fulfilled / delivered
    if (dispatchStatus === "delivered" || req.body.fulfillAndDelete === true) {
      await deleteHardcopyOrder(id);
      logger.info({ id, recipient: existing.recipientName }, "Hardcopy order fulfilled (delivered) and deleted from records");
      res.json({
        success: true,
        message: `Order for ${existing.recipientName} marked as delivered (fulfilled) and permanently removed from dispatch records`,
        fulfilled: true,
        deleted: true,
        orderId: id,
      });
      return;
    }

    const updates: Partial<HardcopyOrder> = {};
    if (dispatchStatus !== undefined) updates.dispatchStatus = dispatchStatus;
    if (courierName !== undefined) updates.courierName = courierName;
    if (trackingNumber !== undefined) updates.trackingNumber = trackingNumber;
    if (paymentStatus !== undefined) updates.paymentStatus = paymentStatus;

    const updated = await updateHardcopyOrder(id, updates);

    res.json({ success: true, message: "Order updated successfully", order: updated });
  } catch (err: any) {
    logger.error({ err }, "Error updating hardcopy order");
    res.status(500).json({ error: err.message || "Failed to update order" });
  }
});

// DELETE /orders/hardcopy/:id — Admin Deletes Fulfilled or Stale Order
router.delete("/orders/hardcopy/:id", requireAuth, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;

    const existing = await getHardcopyOrderById(id);
    if (!existing) {
      res.status(404).json({ error: "Hardcopy order not found" });
      return;
    }

    await deleteHardcopyOrder(id);
    logger.info({ id, recipient: existing.recipientName }, "Hardcopy order deleted");
    res.json({ success: true, message: `Hardcopy order for ${existing.recipientName} deleted successfully`, id });
  } catch (err: any) {
    logger.error({ err }, "Error deleting hardcopy order");
    res.status(500).json({ error: err.message || "Failed to delete order" });
  }
});

// GET /orders/receipt/:filename — Stream Payment Receipt Image or PDF
router.get("/orders/receipt/:filename", async (req, res): Promise<void> => {
  try {
    const rawFilename = req.params.filename;
    if (!rawFilename || !/^[\w\-\.]+$/.test(rawFilename)) {
      res.status(400).json({ error: "Invalid receipt filename" });
      return;
    }

    const storagePath = `receipts/${rawFilename}`;
    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("certificates")
      .download(storagePath);

    if (downloadError || !fileBlob) {
      logger.error({ downloadError, storagePath }, "Failed to download receipt from storage");
      res.status(404).json({ error: "Receipt file not found" });
      return;
    }

    const buffer = Buffer.from(await fileBlob.arrayBuffer());
    const isPdf = rawFilename.endsWith(".pdf");
    const isJpg = rawFilename.endsWith(".jpg") || rawFilename.endsWith(".jpeg");
    const contentType = isPdf ? "application/pdf" : isJpg ? "image/jpeg" : "image/png";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename="${rawFilename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err: any) {
    logger.error({ err }, "Error serving receipt file");
    res.status(500).json({ error: "Failed to load receipt" });
  }
});

// GET /storage/certificates/*path — Catch-all for stored assets
router.get("/storage/certificates/*path", async (req, res): Promise<void> => {
  try {
    const rawPath = (req.params as any)?.path;
    const fullPath = Array.isArray(rawPath) ? rawPath.join("/") : (rawPath || "");
    if (!fullPath) {
      res.status(400).json({ error: "Missing file path" });
      return;
    }

    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("certificates")
      .download(fullPath);

    if (downloadError || !fileBlob) {
      res.status(404).json({ error: "File not found" });
      return;
    }

    const buffer = Buffer.from(await fileBlob.arrayBuffer());
    const isPdf = fullPath.endsWith(".pdf");
    const isJpg = fullPath.endsWith(".jpg") || fullPath.endsWith(".jpeg");
    const contentType = isPdf ? "application/pdf" : isJpg ? "image/jpeg" : "image/png";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to load file" });
  }
});

export default router;
