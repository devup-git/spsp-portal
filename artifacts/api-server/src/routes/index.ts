import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import certificatesRouter from "./certificates";
import verificationRouter from "./verification";
import conferenceRouter from "./conference";
import inducteesRouter from "./inductees";
import ordersRouter from "./orders";
import storageRouter from "./storage";
import requestsRouter from "./requests";
import membershipApplicationsRouter from "./membershipApplications";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(certificatesRouter);
router.use(verificationRouter);
router.use(conferenceRouter);
router.use(inducteesRouter);
router.use(ordersRouter);
router.use(storageRouter);
router.use(requestsRouter);
router.use(membershipApplicationsRouter);

export default router;
