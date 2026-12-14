import { supabase } from "./supabase";
import { logger } from "./logger";
import { fetchAllRows } from "./supabaseQuery";
import { randomUUID } from "crypto";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface InducteeSubmission {
  id: string;
  editToken?: string | null;
  fullName: string;
  email: string;
  phone?: string | null;
  membershipCategory: string;
  photoUrl?: string | null;
  cohort?: string | null;
  status: "pending" | "approved" | "declined";
  adminNotes?: string | null;
  certificateId?: string | null;
  membershipNumber?: string | null;
  wantsHardCopy?: boolean | null;
  deliveryAddress?: string | null;
  city?: string | null;
  state?: string | null;
  deliveryNotes?: string | null;
  submittedAt: string;
  updatedAt: string;
}

export interface HardcopyOrder {
  id: string;
  certificateId?: string | null;
  verificationCode?: string | null;
  membershipNumber?: string | null;
  recipientName: string;
  category: string;
  deliveryAddress: string;
  city: string;
  state: string;
  phone: string;
  deliveryNotes?: string | null;
  receiptUrl?: string | null;
  fee: number; // ₦50,000
  paymentStatus: "paid" | "pending_verification";
  dispatchStatus: "pending" | "processing" | "dispatched" | "delivered";
  courierName?: string | null;
  trackingNumber?: string | null;
  fulfilledAt?: string | null;
  editToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function rowToInductee(row: any): InducteeSubmission {
  return {
    id: row.id,
    editToken: row.edit_token ?? null,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    membershipCategory: row.membership_category,
    photoUrl: row.photo_url ?? null,
    cohort: row.cohort ?? null,
    status: row.status,
    adminNotes: row.admin_notes ?? null,
    certificateId: row.certificate_id ?? null,
    membershipNumber: row.membership_number ?? null,
    wantsHardCopy: row.wants_hard_copy ?? false,
    deliveryAddress: row.delivery_address ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    deliveryNotes: row.delivery_notes ?? null,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

export function inducteeToRow(item: Partial<InducteeSubmission>): any {
  const row: any = {};
  if (item.id !== undefined) row.id = item.id;
  if (item.fullName !== undefined) row.full_name = item.fullName;
  if (item.email !== undefined) row.email = item.email;
  if (item.phone !== undefined) row.phone = item.phone;
  if (item.membershipCategory !== undefined) row.membership_category = item.membershipCategory;
  if (item.photoUrl !== undefined) row.photo_url = item.photoUrl;
  if (item.cohort !== undefined) row.cohort = item.cohort;
  if (item.status !== undefined) row.status = item.status;
  if (item.adminNotes !== undefined) row.admin_notes = item.adminNotes;
  if (item.certificateId !== undefined) row.certificate_id = item.certificateId;
  if (item.membershipNumber !== undefined) row.membership_number = item.membershipNumber;
  if (item.wantsHardCopy !== undefined) row.wants_hard_copy = item.wantsHardCopy;
  if (item.deliveryAddress !== undefined) row.delivery_address = item.deliveryAddress;
  if (item.city !== undefined) row.city = item.city;
  if (item.state !== undefined) row.state = item.state;
  if (item.deliveryNotes !== undefined) row.delivery_notes = item.deliveryNotes;
  if (item.editToken !== undefined) row.edit_token = item.editToken;
  if (item.submittedAt !== undefined) row.submitted_at = item.submittedAt;
  if (item.updatedAt !== undefined) row.updated_at = item.updatedAt;
  return row;
}

export function rowToOrder(row: any): HardcopyOrder {
  let parsedReceiptUrl: string | null = row.receipt_url ?? null;
  let cleanNotes: string | null = row.delivery_notes ?? null;

  if (cleanNotes) {
    const tagMatch = cleanNotes.match(/\[RECEIPT_URL:\s*([^\]]+)\]/);
    if (tagMatch) {
      if (!parsedReceiptUrl) parsedReceiptUrl = tagMatch[1].trim();
      cleanNotes = cleanNotes.replace(/\[RECEIPT_URL:\s*[^\]]+\]/, "").trim() || null;
    } else {
      const oldMatch = cleanNotes.match(/Payment Receipt Attached:\s*([^\s|]+)/);
      if (oldMatch) {
        if (!parsedReceiptUrl) parsedReceiptUrl = oldMatch[1].trim();
        cleanNotes = cleanNotes.replace(/Payment Receipt Attached:\s*[^\s|]+/, "").replace(/\|\s*$/, "").trim() || null;
      }
    }
  }

  return {
    id: row.id,
    certificateId: row.certificate_id ?? null,
    verificationCode: row.verification_code ?? null,
    membershipNumber: row.membership_number ?? null,
    recipientName: row.recipient_name,
    category: row.category,
    deliveryAddress: row.delivery_address,
    city: row.city,
    state: row.state,
    phone: row.phone,
    deliveryNotes: cleanNotes,
    receiptUrl: parsedReceiptUrl,
    fee: row.fee ?? 50000,
    paymentStatus: row.payment_status ?? "pending_verification",
    dispatchStatus: row.dispatch_status ?? "pending",
    courierName: row.courier_name ?? null,
    trackingNumber: row.tracking_number ?? null,
    fulfilledAt: row.fulfilled_at ?? null,
    editToken: row.edit_token ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function orderToRow(item: Partial<HardcopyOrder>): any {
  const row: any = {};
  if (item.id !== undefined) row.id = item.id;
  if (item.certificateId !== undefined) row.certificate_id = item.certificateId;
  if (item.verificationCode !== undefined) row.verification_code = item.verificationCode;
  if (item.membershipNumber !== undefined) row.membership_number = item.membershipNumber;
  if (item.recipientName !== undefined) row.recipient_name = item.recipientName;
  if (item.category !== undefined) row.category = item.category;
  if (item.deliveryAddress !== undefined) row.delivery_address = item.deliveryAddress;
  if (item.city !== undefined) row.city = item.city;
  if (item.state !== undefined) row.state = item.state;
  if (item.phone !== undefined) row.phone = item.phone;

  if (item.deliveryNotes !== undefined) {
    const cleaned = item.deliveryNotes
      ? item.deliveryNotes.replace(/\[RECEIPT_URL:[^\]]+\]/g, "").trim()
      : "";
    row.delivery_notes = cleaned || null;
  }
  if (item.receiptUrl !== undefined) {
    row.receipt_url = item.receiptUrl;
  }

  if (item.fee !== undefined) row.fee = item.fee;
  if (item.paymentStatus !== undefined) row.payment_status = item.paymentStatus;
  if (item.dispatchStatus !== undefined) row.dispatch_status = item.dispatchStatus;
  if (item.courierName !== undefined) row.courier_name = item.courierName;
  if (item.trackingNumber !== undefined) row.tracking_number = item.trackingNumber;
  if (item.fulfilledAt !== undefined) row.fulfilled_at = item.fulfilledAt;
  if (item.editToken !== undefined) row.edit_token = item.editToken;
  if (item.createdAt !== undefined) row.created_at = item.createdAt;
  if (item.updatedAt !== undefined) row.updated_at = item.updatedAt;
  return row;
}

// ── Inductees Store (Supabase Table) ──────────────────────────────────────────

export async function getInducteeSubmissions(): Promise<InducteeSubmission[]> {
  try {
    const data = await fetchAllRows((from, to) =>
      supabase
        .from("inductee_submissions")
        .select("*")
        .order("submitted_at", { ascending: false })
        .range(from, to),
    );
    return data.map(rowToInductee);
  } catch (err) {
    logger.error({ err }, "Error fetching inductee submissions from Supabase table");
    return [];
  }
}

export async function getInducteeById(id: string): Promise<InducteeSubmission | null> {
  try {
    const { data, error } = await supabase
      .from("inductee_submissions")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error || !data) return null;
    return rowToInductee(data);
  } catch (err) {
    logger.error({ err, id }, "Error fetching inductee by ID");
    return null;
  }
}

export async function getInducteeByEditToken(token: string): Promise<InducteeSubmission | null> {
  if (!UUID_REGEX.test(token)) return null;
  try {
    const { data, error } = await supabase
      .from("inductee_submissions")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (error || !data) return null;
    return rowToInductee(data);
  } catch (err) {
    logger.error({ err }, "Error fetching inductee by edit token");
    return null;
  }
}

export async function findActiveInducteeByEmail(email: string): Promise<InducteeSubmission | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const { data, error } = await supabase
      .from("inductee_submissions")
      .select("*")
      .ilike("email", cleanEmail)
      .neq("status", "declined")
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return rowToInductee(data);
  } catch (err) {
    logger.error({ err }, "Error checking existing inductee submission by email");
    return null;
  }
}

export async function createInducteeSubmission(
  item: Omit<InducteeSubmission, "id" | "submittedAt" | "updatedAt"> & { id?: string }
): Promise<InducteeSubmission> {
  const row = inducteeToRow(item);
  if (!row.edit_token) row.edit_token = randomUUID();
  row.submitted_at = new Date().toISOString();
  row.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("inductee_submissions")
    .insert(row)
    .select()
    .single();

  if (error) {
    logger.error({ error }, "Failed to insert inductee submission into Supabase table");
    throw new Error(`Failed to save inductee submission: ${error.message}`);
  }

  return rowToInductee(data);
}

export async function updateInducteeSubmission(
  id: string,
  updates: Partial<InducteeSubmission>
): Promise<InducteeSubmission | null> {
  const row = inducteeToRow(updates);
  row.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("inductee_submissions")
    .update(row)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    logger.error({ error, id }, "Failed to update inductee submission");
    throw new Error(`Failed to update inductee submission: ${error.message}`);
  }

  return rowToInductee(data);
}

export async function saveInducteeSubmissions(items: InducteeSubmission[]): Promise<void> {
  if (items.length === 0) return;
  try {
    const rows = items.map(inducteeToRow);
    const { error } = await supabase
      .from("inductee_submissions")
      .upsert(rows, { onConflict: "id" });

    if (error) {
      logger.error({ error }, "Failed to batch upsert inductee submissions");
    }
  } catch (err) {
    logger.error({ err }, "Error in saveInducteeSubmissions");
  }
}

export async function deleteInducteeSubmission(id: string): Promise<boolean> {
  const { error } = await supabase
    .from("inductee_submissions")
    .delete()
    .eq("id", id);

  if (error) {
    logger.error({ error, id }, "Failed to delete inductee submission");
    throw new Error(`Failed to delete inductee submission: ${error.message}`);
  }

  return true;
}

// ── Hardcopy Orders Store (Supabase Table) ────────────────────────────────────

export async function getHardcopyOrders(): Promise<HardcopyOrder[]> {
  try {
    const data = await fetchAllRows((from, to) =>
      supabase
        .from("hardcopy_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .range(from, to),
    );
    return data.map(rowToOrder);
  } catch (err) {
    logger.error({ err }, "Error fetching hardcopy orders from Supabase table");
    return [];
  }
}

export async function getHardcopyOrderById(id: string): Promise<HardcopyOrder | null> {
  try {
    const { data, error } = await supabase
      .from("hardcopy_orders")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error || !data) return null;
    return rowToOrder(data);
  } catch (err) {
    logger.error({ err, id }, "Error fetching hardcopy order by ID");
    return null;
  }
}

export async function getHardcopyOrderByEditToken(token: string): Promise<HardcopyOrder | null> {
  if (!UUID_REGEX.test(token)) return null;
  try {
    const { data, error } = await supabase
      .from("hardcopy_orders")
      .select("*")
      .eq("edit_token", token)
      .maybeSingle();

    if (error || !data) return null;
    return rowToOrder(data);
  } catch (err) {
    logger.error({ err }, "Error fetching hardcopy order by edit token");
    return null;
  }
}

export async function findActiveHardcopyOrder(params: {
  certificateId?: string | null;
  verificationCode?: string | null;
  membershipNumber?: string | null;
  recipientName?: string | null;
  phone?: string | null;
}): Promise<HardcopyOrder | null> {
  try {
    const orders = await getHardcopyOrders();
    return (
      orders.find((o) => {
        if (params.certificateId && o.certificateId && o.certificateId === params.certificateId) {
          return true;
        }
        if (
          params.verificationCode &&
          o.verificationCode &&
          o.verificationCode.trim().toLowerCase() === params.verificationCode.trim().toLowerCase()
        ) {
          return true;
        }
        if (
          params.membershipNumber &&
          o.membershipNumber &&
          o.membershipNumber.trim().toLowerCase() === params.membershipNumber.trim().toLowerCase()
        ) {
          return true;
        }
        if (
          !params.certificateId &&
          !params.verificationCode &&
          !params.membershipNumber &&
          params.recipientName &&
          params.phone &&
          o.recipientName.trim().toLowerCase() === params.recipientName.trim().toLowerCase() &&
          o.phone.replace(/\s+/g, "") === params.phone.replace(/\s+/g, "")
        ) {
          return true;
        }
        return false;
      }) ?? null
    );
  } catch (err) {
    logger.error({ err }, "Error checking active hardcopy order");
    return null;
  }
}

export async function createHardcopyOrder(
  item: Omit<HardcopyOrder, "id" | "createdAt" | "updatedAt"> & { id?: string }
): Promise<HardcopyOrder> {
  const row = orderToRow(item);
  if (!row.edit_token) row.edit_token = randomUUID();
  row.created_at = new Date().toISOString();
  row.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("hardcopy_orders")
    .insert(row)
    .select()
    .single();

  if (error) {
    logger.error({ error }, "Failed to insert hardcopy order into Supabase table");
    throw new Error(`Failed to save hardcopy order: ${error.message}`);
  }

  return rowToOrder(data);
}

export async function updateHardcopyOrder(
  id: string,
  updates: Partial<HardcopyOrder>
): Promise<HardcopyOrder | null> {
  const row = orderToRow(updates);
  row.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("hardcopy_orders")
    .update(row)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    logger.error({ error, id }, "Failed to update hardcopy order");
    throw new Error(`Failed to update hardcopy order: ${error.message}`);
  }

  return rowToOrder(data);
}

export async function saveHardcopyOrders(items: HardcopyOrder[]): Promise<void> {
  if (items.length === 0) return;
  try {
    const rows = items.map(orderToRow);
    const { error } = await supabase
      .from("hardcopy_orders")
      .upsert(rows, { onConflict: "id" });

    if (error) {
      logger.error({ error }, "Failed to batch upsert hardcopy orders");
    }
  } catch (err) {
    logger.error({ err }, "Error in saveHardcopyOrders");
  }
}

export async function deleteHardcopyOrder(id: string): Promise<boolean> {
  const { error } = await supabase
    .from("hardcopy_orders")
    .delete()
    .eq("id", id);

  if (error) {
    logger.error({ error, id }, "Failed to delete hardcopy order");
    throw new Error(`Failed to delete hardcopy order: ${error.message}`);
  }

  return true;
}


// ── Member Photos Store (Supabase Table) ──────────────────────────────────────

export async function getPhotoStore(): Promise<Record<string, string>> {
  try {
    const data = await fetchAllRows<{ lookup_key: string; photo_url: string }>((from, to) =>
      supabase
        .from("member_photos")
        .select("lookup_key, photo_url")
        .range(from, to),
    );

    const mapping: Record<string, string> = {};
    for (const row of data) {
      if (row.lookup_key && row.photo_url) {
        mapping[row.lookup_key] = row.photo_url;
      }
    }
    return mapping;
  } catch (err) {
    logger.error({ err }, "Error fetching member photos from Supabase table");
    return {};
  }
}

export async function savePhotoMapping(key: string, photoUrl: string): Promise<void> {
  if (!key || !photoUrl) return;
  try {
    const { error } = await supabase
      .from("member_photos")
      .upsert({
        lookup_key: key,
        photo_url: photoUrl,
      }, { onConflict: "lookup_key" });

    if (error) {
      logger.error({ error, key }, "Failed to upsert member photo mapping");
    }
  } catch (err) {
    logger.error({ err, key }, "Unexpected error saving member photo mapping");
  }
}
