import { Router, type IRouter } from "express";
import healthRouter from "./health";
import certificatesRouter from "./certificates";
import verificationRouter from "./verification";
import conferenceRouter from "./conference";
import inducteesRouter from "./inductees";
import ordersRouter from "./orders";
import storageRouter from "./storage";
import requestsRouter from "./requests";

const router: IRouter = Router();

router.use(healthRouter);
router.use(certificatesRouter);
router.use(verificationRouter);
router.use(conferenceRouter);
router.use(inducteesRouter);
router.use(ordersRouter);
router.use(storageRouter);
router.use(requestsRouter);

export default router;
