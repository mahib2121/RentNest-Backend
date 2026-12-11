import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/auth";
import { DashboardController } from "./dashboard.controller";

const router = Router();

// Any logged-in user: dashboard for their own role
router.get("/me", auth(), DashboardController.getMyDashboard);

router.get("/admin", auth(Role.ADMIN), DashboardController.getAdminDashboard);

router.get(
  "/landlord",
  auth(Role.LANDLORD),
  DashboardController.getLandlordDashboard,
);

router.get(
  "/tenant",
  auth(Role.TENANT),
  DashboardController.getTenantDashboard,
);

export const dashboardRoutes = router;
