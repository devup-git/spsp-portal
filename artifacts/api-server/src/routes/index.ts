import { Router, type IRouter } from "express";
import healthRouter from "./health";
import certificatesRouter from "./certificates";
import verificationRouter from "./verification";
import conferenceRouter from "./conference";
import inducteesRouter from "./inductees";
import ordersRouter from "./orders";

const router: IRouter = Router();

router.use(healthRouter);
router.use(certificatesRouter);
router.use(verificationRouter);
router.use(conferenceRouter);
router.use(inducteesRouter);
router.use(ordersRouter);

export default router;
