import multer from "multer";
import httpStatus from "http-status";
import AppError from "../utils/AppError";

export const MAX_IMAGES_PER_PROPERTY = 10;
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_IMAGES_PER_PROPERTY },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) return cb(null, true);
    cb(
      new AppError(
        httpStatus.BAD_REQUEST,
        `Invalid file type "${file.mimetype}". Allowed: jpeg, png, webp, avif`,
      ),
    );
  },
});
