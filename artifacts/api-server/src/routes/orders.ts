import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";
import { requireAdmin } from "../middlewares/auth";
import { publicFormRateLimiter } from "../middlewares/rateLimit";
import {
  getHardcopyOrders,
  getHardcopyOrderById,
  getHardcopyOrderByEditToken,
  findActiveHardcopyOrder,
  createHardcopyOrder,
  updateHardcopyOrder,
  deleteHardcopyOrder,
  type HardcopyOrder,
} from "../lib/dataStore";

import { supabase } from "../lib/supabase";

const router: IRouter = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toPublicHardcopyOrderView(order: HardcopyOrder) {
  return {
    id: order.id,
    certificateId: order.certificateId,
    verificationCode: order.verificationCode,
    membershipNumber: order.membershipNumber,
    recipientName: order.recipientName,
    category: order.category,
    deliveryAddress: order.deliveryAddress,
    city: order.city,
    state: order.state,
    phone: order.phone,
    deliveryNotes: order.deliveryNotes,
    receiptUrl: order.receiptUrl,
    paymentStatus: order.paymentStatus,
    dispatchStatus: order.dispatchStatus,
    editToken: order.editToken,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

async function uploadOrderReceiptIfDataUrl(
  receiptUrl: string | null | undefined,
  verificationCode?: string | null,
): Promise<string | null> {
  if (!receiptUrl || typeof receiptUrl !== "string") return null;
  if (!receiptUrl.startsWith("data:")) return receiptUrl;
  try {
    const matches = receiptUrl.match(/^data:([A-Za-z0-9\-+\/]+);base64,(.+)$/);
    if (matches && matches[2]) {
      const mime = matches[1];
      const ext = mime.includes("pdf") ? "pdf" : mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : "png";
      const receiptBuf = Buffer.from(matches[2], "base64");
      const safeCode = (verificationCode || "order").replace(/[^a-zA-Z0-9_-]/g, "_");
      const receiptFilename = `receipts/${safeCode}_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("certificates")
        .upload(receiptFilename, receiptBuf, { contentType: mime, upsert: true });
      if (!upErr) {
        return `/api/orders/receipt/${encodeURIComponent(receiptFilename.replace(/^receipts\//, ""))}`;
      }
      logger.error({ upErr }, "Could not upload receipt to Supabase storage");
    }
  } catch (rErr) {
    logger.warn({ rErr }, "Could not upload receipt to storage");
  }
  return receiptUrl;
}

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

    const existingActive = await findActiveHardcopyOrder({
      verificationCode,
      phone,
      membershipNumber,
    });
    if (existingActive) {
      res.status(409).json({
        error:
          "An active hardcopy dispatch order already exists for this certificate or phone number. Duplicate orders are not permitted—please edit your existing order instead.",
        code: "DUPLICATE_SUBMISSION",
      });
      return;
    }

    const receiptLink = await uploadOrderReceiptIfDataUrl(receiptUrl, verificationCode);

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
      editToken: newOrder.editToken,
      order: toPublicHardcopyOrderView(newOrder),
    });
  } catch (err: any) {
    logger.error({ err }, "Error placing hardcopy order");
    res.status(500).json({ error: err.message || "Failed to place hardcopy order" });
  }
});

// GET /orders/hardcopy/by-token/:token — Public Load Existing Order for Edit Mode
router.get("/orders/hardcopy/by-token/:token", async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getHardcopyOrderByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Hardcopy order not found for this edit token" });
      return;
    }
    res.json({ order: toPublicHardcopyOrderView(existing) });
  } catch (err: any) {
    logger.error({ err }, "Error fetching hardcopy order by edit token");
    res.status(500).json({ error: err.message || "Failed to load hardcopy order" });
  }
});

// PATCH /orders/hardcopy/by-token/:token — Public Edit Existing Hardcopy Order
router.patch("/orders/hardcopy/by-token/:token", publicFormRateLimiter, async (req, res): Promise<void> => {
  try {
    const token = String(req.params.token || "").trim();
    if (!UUID_REGEX.test(token)) {
      res.status(400).json({ error: "Invalid edit token" });
      return;
    }
    const existing = await getHardcopyOrderByEditToken(token);
    if (!existing) {
      res.status(404).json({ error: "Hardcopy order not found for this edit token" });
      return;
    }
    if (existing.dispatchStatus === "dispatched" || existing.dispatchStatus === "delivered") {
      res.status(409).json({ error: "This hardcopy order has already been dispatched and can no longer be modified." });
      return;
    }

    const { recipientName, deliveryAddress, city, state, phone, deliveryNotes, receiptUrl } = req.body;
    const nextReceipt = receiptUrl
      ? await uploadOrderReceiptIfDataUrl(receiptUrl, existing.verificationCode)
      : existing.receiptUrl;

    const updated = await updateHardcopyOrder(existing.id, {
      ...(typeof recipientName === "string" && recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
      ...(typeof deliveryAddress === "string" && deliveryAddress.trim()
        ? { deliveryAddress: deliveryAddress.trim() }
        : {}),
      ...(typeof city === "string" && city.trim() ? { city: city.trim() } : {}),
      ...(typeof state === "string" && state.trim() ? { state: state.trim() } : {}),
      ...(typeof phone === "string" && phone.trim() ? { phone: phone.trim() } : {}),
      ...(deliveryNotes !== undefined ? { deliveryNotes: deliveryNotes ? String(deliveryNotes).trim() : null } : {}),
      ...(nextReceipt !== existing.receiptUrl ? { receiptUrl: nextReceipt } : {}),
    });

    res.json({
      success: true,
      message: "Your existing hardcopy dispatch order has been updated.",
      order: updated ? toPublicHardcopyOrderView(updated) : null,
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating hardcopy order by edit token");
    res.status(500).json({ error: err.message || "Failed to update hardcopy order" });
  }
});

// GET /orders/hardcopy — Admin Listing
router.get("/orders/hardcopy", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { status, search, includeDelivered } = req.query;
    const allOrders = await getHardcopyOrders();
    const showDelivered = includeDelivered === "true" || status === "delivered";

    let orders = showDelivered
      ? allOrders
      : allOrders.filter((o) => o.dispatchStatus !== "delivered");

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
      pendingCount: allOrders.filter((o) => o.dispatchStatus === "pending").length,
      processingCount: allOrders.filter((o) => o.dispatchStatus === "processing").length,
      dispatchedCount: allOrders.filter((o) => o.dispatchStatus === "dispatched").length,
      deliveredCount: allOrders.filter((o) => o.dispatchStatus === "delivered").length,
    });
  } catch (err: any) {
    logger.error({ err }, "Error fetching hardcopy orders");
    res.status(500).json({ error: err.message || "Failed to fetch orders" });
  }
});

// PATCH /orders/hardcopy/:id — Admin Updates Order Dispatch Status
router.patch("/orders/hardcopy/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawId = req.params.id;
    const id = (Array.isArray(rawId) ? rawId[0] : rawId) as string;
    const { dispatchStatus, courierName, trackingNumber, paymentStatus } = req.body;

    const existing = await getHardcopyOrderById(id);
    if (!existing) {
      res.status(404).json({ error: "Hardcopy order not found" });
      return;
    }

    const updates: Partial<HardcopyOrder> = {};
    if (dispatchStatus !== undefined) {
      updates.dispatchStatus = dispatchStatus;
      if (dispatchStatus === "delivered") {
        updates.fulfilledAt = existing.fulfilledAt || new Date().toISOString();
      } else if (existing.dispatchStatus === "delivered") {
        updates.fulfilledAt = null;
      }
    }
    if (courierName !== undefined) updates.courierName = courierName;
    if (trackingNumber !== undefined) updates.trackingNumber = trackingNumber;
    if (paymentStatus !== undefined) updates.paymentStatus = paymentStatus;

    const updated = await updateHardcopyOrder(id, updates);

    if (updates.dispatchStatus === "delivered") {
      logger.info({ id, recipient: existing.recipientName }, "Hardcopy order marked delivered and archived");
    }

    res.json({
      success: true,
      message:
        updates.dispatchStatus === "delivered"
          ? `Order for ${existing.recipientName} marked as delivered and moved to archive.`
          : "Order updated successfully",
      archived: updates.dispatchStatus === "delivered",
      order: updated,
    });
  } catch (err: any) {
    logger.error({ err }, "Error updating hardcopy order");
    res.status(500).json({ error: err.message || "Failed to update order" });
  }
});

// DELETE /orders/hardcopy/:id — Admin Deletes Fulfilled or Stale Order
router.delete("/orders/hardcopy/:id", requireAdmin, async (req, res): Promise<void> => {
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

// GET /orders/receipt/:filename — Stream Payment Receipt Image or PDF (Admin Only)
router.get("/orders/receipt/:filename", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawFilename = Array.isArray(req.params.filename)
      ? req.params.filename[0]
      : String(req.params.filename || "");
    if (!rawFilename || !/^[\w\-\.]+$/.test(rawFilename) || rawFilename.includes("..")) {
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

// GET /storage/certificates/*path — Protected admin access for stored assets
router.get("/storage/certificates/*path", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rawPath = (req.params as any)?.path;
    const fullPath = Array.isArray(rawPath) ? rawPath.join("/") : (rawPath || "");
    const allowedPrefix =
      fullPath.startsWith("receipts/") ||
      fullPath.startsWith("application-receipts/") ||
      /^[\w\-]+\.pdf$/.test(fullPath);

    if (!fullPath || fullPath.includes("..") || fullPath.includes("\\") || fullPath.startsWith("/") || !allowedPrefix) {
      res.status(400).json({ error: "Invalid or forbidden file path" });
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
