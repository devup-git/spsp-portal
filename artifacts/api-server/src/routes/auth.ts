import { Router, type IRouter } from "express";
import { requireAuth, isAdminUser } from "../middlewares/auth";

const router: IRouter = Router();

// GET /auth/me — Returns authenticated user identity & admin authorization status
router.get("/auth/me", requireAuth, (req, res) => {
  const user = (req as any).user;
  res.json({
    authenticated: true,
    userId: user?.id ?? null,
    email: user?.email ?? null,
    isAdmin: isAdminUser(user),
  });
});

export default router;
