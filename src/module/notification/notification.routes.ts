import { Router } from "express";
import { auth } from "../../middleware/auth";
import { notificationController } from "./notification.controller";

const router = Router();

// Any logged-in user (no role restriction)
router.post("/pusher/auth", auth(), notificationController.pusherAuth);

router.get("/", auth(), notificationController.getMyNotifications);

router.patch("/read-all", auth(), notificationController.markAllAsRead);

router.patch("/:id/read", auth(), notificationController.markAsRead);

export const notificationRoutes = router;
