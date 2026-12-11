import { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";

// Browsers reject a SameSite=None cookie unless it is also Secure, and
// Secure cookies need HTTPS. So:
// - production (Vercel, HTTPS, frontend on another domain): None + Secure
// - local dev (http://localhost:3000 -> http://localhost:5000 is same-site): Lax
const isProduction = process.env.NODE_ENV === "production";

const baseCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  path: "/",
};

// Keep the cookie alive exactly as long as the token inside it is valid.
const maxAgeFromToken = (token: string) => {
  const decoded = jwt.decode(token) as { exp?: number } | null;
  if (!decoded?.exp) return undefined;
  return Math.max(decoded.exp * 1000 - Date.now(), 0);
};

export const setAuthCookie = (
  res: Response,
  name: "accessToken" | "refreshToken",
  token: string,
) => {
  res.cookie(name, token, {
    ...baseCookieOptions,
    maxAge: maxAgeFromToken(token),
  });
};

export const clearAuthCookies = (res: Response) => {
  res.clearCookie("accessToken", baseCookieOptions);
  res.clearCookie("refreshToken", baseCookieOptions);
};
