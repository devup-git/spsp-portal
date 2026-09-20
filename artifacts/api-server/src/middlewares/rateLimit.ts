import type { Request, Response, NextFunction } from "express";

interface RateLimitOptions {
  windowMs: number; // e.g. 60 * 1000 for 1 minute
  max: number;      // max requests per windowMs
  message?: string;
}

interface ClientRecord {
  count: number;
  resetTime: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max, message = "Too many requests, please try again later." } = options;
  const ipStore = new Map<string, ClientRecord>();

  // Periodically clean up expired entries every 2 minutes
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of ipStore.entries()) {
      if (now > record.resetTime) {
        ipStore.delete(ip);
      }
    }
  }, 2 * 60 * 1000);

  // Allow Node process to exit gracefully without keeping timer alive
  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    // Extract client IP address (supporting X-Forwarded-For when behind proxy)
    const forwarded = req.headers["x-forwarded-for"];
    const ip = (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : req.socket.remoteAddress) || "unknown";

    const now = Date.now();
    let record = ipStore.get(ip);

    if (!record || now > record.resetTime) {
      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      ipStore.set(ip, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, max - record.count);
    const resetSeconds = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader("RateLimit-Limit", max);
    res.setHeader("RateLimit-Remaining", remaining);
    res.setHeader("RateLimit-Reset", resetSeconds);

    if (record.count > max) {
      res.setHeader("Retry-After", resetSeconds);
      res.status(429).json({
        error: message,
        statusCode: 429,
        retryAfterSeconds: resetSeconds,
      });
      return;
    }

    next();
  };
}

// Pre-configured rate limiters
export const verificationRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 60,             // 60 requests per minute
  message: "Verification rate limit exceeded. Please wait a minute before trying again.",
});

export const pdfDownloadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 30,             // 30 downloads per minute
  message: "Certificate download rate limit exceeded. Please wait a moment.",
});

export const writeRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 20,             // 20 write operations per minute
  message: "Too many write requests. Please slow down.",
});

export const publicFormRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                  // 10 submissions per 15 minutes
  message: "Too many form submissions. Please try again later.",
});

export const bulkEmailRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 3,                  // 3 bulk dispatch triggers per 5 minutes
  message: "Email dispatch rate limit reached. Please wait a few minutes.",
});

export const bulkCertificateRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 120,            // 120 batch dispatches per minute for authenticated bulk actions
  message: "Bulk certificate generation rate limit exceeded. Please wait a moment.",
});


