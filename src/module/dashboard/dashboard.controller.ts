import { Request, Response } from "express";
import HttpStatus from "http-status";
import { Role } from "../../../generated/prisma/enums";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { DashboardQuery } from "./dashboard.interface";
import { DashboardService } from "./dashboard.service";

const getAdminDashboard = catchAsync(async (req: Request, res: Response) => {
  const result = await DashboardService.getAdminDashboard(
    req.query as DashboardQuery,
  );

  sendResponse(res, {
    success: true,
    statusCode: HttpStatus.OK,
    message: "Admin dashboard retrieved successfully",
    data: result,
  });
});

const getLandlordDashboard = catchAsync(async (req: Request, res: Response) => {
  const result = await DashboardService.getLandlordDashboard(
    req.user!.id,
    req.query as DashboardQuery,
  );

  sendResponse(res, {
    success: true,
    statusCode: HttpStatus.OK,
    message: "Landlord dashboard retrieved successfully",
    data: result,
  });
});

const getTenantDashboard = catchAsync(async (req: Request, res: Response) => {
  const result = await DashboardService.getTenantDashboard(
    req.user!.id,
    req.query as DashboardQuery,
  );

  sendResponse(res, {
    success: true,
    statusCode: HttpStatus.OK,
    message: "Tenant dashboard retrieved successfully",
    data: result,
  });
});

// Returns the dashboard matching the logged-in user's role.
const getMyDashboard = catchAsync(async (req: Request, res: Response) => {
  const { id, role } = req.user!;
  const query = req.query as DashboardQuery;

  const result =
    role === Role.ADMIN
      ? await DashboardService.getAdminDashboard(query)
      : role === Role.LANDLORD
        ? await DashboardService.getLandlordDashboard(id, query)
        : await DashboardService.getTenantDashboard(id, query);

  sendResponse(res, {
    success: true,
    statusCode: HttpStatus.OK,
    message: `${role} dashboard retrieved successfully`,
    data: { role, ...result },
  });
});

export const DashboardController = {
  getAdminDashboard,
  getLandlordDashboard,
  getTenantDashboard,
  getMyDashboard,
};
