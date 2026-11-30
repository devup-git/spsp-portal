import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { getAdminEmails, isAdminEmail, isAdminUser, requireAdmin } from "../middlewares/auth";
import { supabase } from "../lib/supabase";

function createMockResponse() {
  const res: any = {
    statusCode: 200,
    body: null as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("auth middleware & admin allowlist", () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  afterEach(() => {
    mock.restoreAll();
    if (originalAdminEmails === undefined) {
      delete process.env.ADMIN_EMAILS;
    } else {
      process.env.ADMIN_EMAILS = originalAdminEmails;
    }
  });

  it("uses default Secretariat emails when ADMIN_EMAILS is unset or blank", () => {
    delete process.env.ADMIN_EMAILS;
    assert.deepEqual(getAdminEmails(), ["rextofiz@gmail.com", "secgenspsp@gmail.com"]);

    process.env.ADMIN_EMAILS = "   ";
    assert.deepEqual(getAdminEmails(), ["rextofiz@gmail.com", "secgenspsp@gmail.com"]);
  });

  it("normalizes case and whitespace from ADMIN_EMAILS", () => {
    process.env.ADMIN_EMAILS = " Alice@SPSP.org.ng ,  BOB@SPSP.ORG.NG ";
    assert.deepEqual(getAdminEmails(), ["alice@spsp.org.ng", "bob@spsp.org.ng"]);
    assert.equal(isAdminEmail("  ALICE@spsp.org.ng "), true);
    assert.equal(isAdminEmail("outsider@spsp.org.ng"), false);
    assert.equal(isAdminEmail(null), false);
  });

  it("treats app_metadata.role === 'admin' or allowlisted email as admin", () => {
    delete process.env.ADMIN_EMAILS;
    assert.equal(isAdminUser({ email: "RExToFiZ@gmail.com" }), true);
    assert.equal(isAdminUser({ email: "user@example.com", app_metadata: { role: "admin" } }), true);
    assert.equal(isAdminUser({ email: "member@example.com", app_metadata: { role: "member" } }), false);
    assert.equal(isAdminUser(null), false);
  });

  it("returns 401 when bearer header is missing or malformed", async () => {
    const req: any = { headers: {}, originalUrl: "/api/certificates" };
    const res = createMockResponse();
    let nextCalled = false;

    await requireAdmin(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  it("returns 403 when authenticated user is not in admin allowlist", async () => {
    delete process.env.ADMIN_EMAILS;
    mock.method(supabase.auth, "getUser", (async () => ({
      data: { user: { id: "u-1", email: "regular-member@example.com", app_metadata: {} } },
      error: null,
    })) as any);

    const req: any = {
      headers: { authorization: "Bearer valid-non-admin-token" },
      originalUrl: "/api/certificates",
    };
    const res = createMockResponse();
    let nextCalled = false;

    await requireAdmin(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.match(res.body?.error || "", /Forbidden/i);
  });

  it("invokes next() when authenticated user is on ADMIN_EMAILS allowlist", async () => {
    delete process.env.ADMIN_EMAILS;
    const mockUser = { id: "u-admin", email: "secgenspsp@gmail.com", app_metadata: {} };
    mock.method(supabase.auth, "getUser", (async () => ({
      data: { user: mockUser },
      error: null,
    })) as any);

    const req: any = {
      headers: { authorization: "Bearer valid-admin-token" },
      originalUrl: "/api/certificates",
    };
    const res = createMockResponse();
    let nextCalled = false;

    await requireAdmin(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(req.user, mockUser);
  });
});
