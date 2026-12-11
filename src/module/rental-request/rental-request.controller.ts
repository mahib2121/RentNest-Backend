import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { RentalRequestService } from "./rental-request.service";

// Errors are passed to the global error handler, which uses the AppError's
// status code (404, 403, 409...) instead of one fixed code per route.
export const RentalRequestController = {
  createRequest: catchAsync(async (req: Request, res: Response) => {
    const result = await RentalRequestService.createRequest(
      req.user!.id,
      req.body,
    );

    res.status(httpStatus.CREATED).json({
      success: true,
      message: "Rental request submitted successfully",
      data: result,
    });
  }),

  getLandlordRequests: catchAsync(async (req: Request, res: Response) => {
    const result = await RentalRequestService.getLandlordRequests(
      req.user!.id,
      req.query.status,
    );

    res.status(httpStatus.OK).json({
      success: true,
      message: "Requests retrieved successfully",
      data: result,
    });
  }),

  updateRequestStatus: catchAsync(async (req: Request, res: Response) => {
    const result = await RentalRequestService.updateRequestStatus(
      req.user!.id,
      req.params.id as string,
      req.body,
    );

    res.status(httpStatus.OK).json({
      success: true,
      message: `Request status updated to ${result.status}`,
      data: result,
    });
  }),

  cancelRequest: catchAsync(async (req: Request, res: Response) => {
    const result = await RentalRequestService.cancelRequest(
      req.user!.id,
      req.params.id as string,
    );

    res.status(httpStatus.OK).json({
      success: true,
      message: "Rental request cancelled",
      data: result,
    });
  }),

  getTenantRequests: catchAsync(async (req: Request, res: Response) => {
    const result = await RentalRequestService.getTenantRequests(req.user!.id);

    res.status(httpStatus.OK).json({
      success: true,
      message: "Rental requests retrieved successfully",
      data: result,
    });
  }),
};
