import { NextFunction, Request, Response } from "express";
import { catchAsync } from "../../utils/catchAsync";
import { authService } from "./auth.service";
import { sendResponse } from "../../utils/sendResponse";
import { clearAuthCookies, setAuthCookie } from "../../utils/authCookies";
import httpStatus from "http-status";

const loginUser = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const payload = req.body;
    const { accessToken, refreshToken } = await authService.loginUser(payload);

    setAuthCookie(res, "accessToken", accessToken);
    setAuthCookie(res, "refreshToken", refreshToken);

    sendResponse(res, {
      success: true,
      statusCode: httpStatus.OK,
      data: { accessToken, refreshToken },
      message: "User logged in successfully",
    });
  },
);

const refreshToken = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const refreshToken = req.cookies.refreshToken;
    const { accessToken } = await authService.refreshToken(refreshToken);

    // Store the new access token so the next request is authenticated
    // without another refresh round-trip.
    setAuthCookie(res, "accessToken", accessToken);

    sendResponse(res, {
      success: true,
      statusCode: httpStatus.OK,
      message: "Access token refreshed successfully",
      data: { accessToken },
    });
  },
);

const logoutUser = catchAsync(async (req: Request, res: Response) => {
  clearAuthCookies(res);

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "User logged out successfully",
  });
});

export const authController = {
  loginUser,
  refreshToken,
  logoutUser,
};
