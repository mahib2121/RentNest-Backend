import { Request, Response } from "express";
import HttpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { notificationService } from "./notification.service";

const getMyNotifications = catchAsync(async (req: Request, res: Response) => {
  const result = await notificationService.getMyNotifications(req.user!.id);

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Notifications retrieved successfully.",
    data: result,
  });
});

const markAsRead = catchAsync(async (req: Request, res: Response) => {
  await notificationService.markAsRead(req.user!.id, req.params.id as string);

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Notification marked as read.",
  });
});

const markAllAsRead = catchAsync(async (req: Request, res: Response) => {
  const result = await notificationService.markAllAsRead(req.user!.id);

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "All notifications marked as read.",
    data: result,
  });
});

// pusher-js posts socket_id and channel_name here (form-encoded or JSON) and
// expects the raw auth object back, not the usual sendResponse wrapper.
const pusherAuth = catchAsync(async (req: Request, res: Response) => {
  const { socket_id, channel_name } = req.body ?? {};

  const authResponse = notificationService.authorizeChannel(
    req.user!.id,
    socket_id,
    channel_name,
  );

  res.status(HttpStatus.OK).json(authResponse);
});

export const notificationController = {
  getMyNotifications,
  markAsRead,
  markAllAsRead,
  pusherAuth,
};
