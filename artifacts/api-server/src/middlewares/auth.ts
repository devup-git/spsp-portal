import type { Request, Response, NextFunction } from "express";
import { supabase } from "../lib/supabase";
import { logger } from "../lib/logger";

const DEFAULT_ADMIN_EMAILS = ["rextofiz@gmail.com", "secgenspsp@gmail.com"];

/**
 * Returns the normalized allowlist of admin emails from ADMIN_EMAILS env var,
 * falling back to the default Secretariat super-admin addresses when unset.
 */
export function getAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS;
  if (!raw || !raw.trim()) {
    return DEFAULT_ADMIN_EMAILS;
  }
  const parsed = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_ADMIN_EMAILS;
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return getAdminEmails().includes(normalized);
}

export function isAdminUser(user: any): boolean {
  if (!user) return false;
  if (user?.app_metadata?.role === "admin") return true;
  return isAdminEmail(user?.email);
}

/**
 * Non-throwing optional check used on shared endpoints (e.g., conference registration)
 * where authenticated admins retain multi-record creation privileges while
 * unauthenticated / public callers are restricted to single-submission edit-only mode.
 */
export async function hasValidAdminSession(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const token = authHeader.split(" ")[1];
  if (!token) return false;
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);
    if (error || !user) return false;
    return isAdminUser(user);
  } catch {
    return false;
  }
}

/**
 * Supabase Auth middleware — validates JWT bearer tokens.
 * No demo bypasses. No dev-mode shortcuts.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
    return;
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    res.status(401).json({ error: "Unauthorized: Empty token" });
    return;
  }

  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);

    if (error || !user) {
      res.status(401).json({ error: "Unauthorized: Invalid or expired token" });
      return;
    }

    (req as any).user = user;
    next();
  } catch (err) {
    logger.error({ err }, "Auth middleware error");
    res.status(401).json({ error: "Unauthorized" });
  }
}

/**
 * Admin authorization middleware — validates Supabase JWT and ensures
 * the authenticated user belongs to the ADMIN_EMAILS allowlist or has app_metadata.role === "admin".
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireAuth(req, res, () => {
    const user = (req as any).user;
    if (!isAdminUser(user)) {
      logger.warn(
        { email: user?.email, userId: user?.id, path: req.originalUrl },
        "Blocked non-admin access attempt to protected admin route",
      );
      res.status(403).json({ error: "Forbidden: Admin privileges required" });
      return;
    }
    next();
  });
}
