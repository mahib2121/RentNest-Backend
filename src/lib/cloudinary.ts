import { v2 as cloudinary, UploadApiResponse } from "cloudinary";
import config from "../config";

cloudinary.config({
  cloud_name: config.cloudinary.cloudName,
  api_key: config.cloudinary.apiKey,
  api_secret: config.cloudinary.apiSecret,
  secure: true,
});

const PROPERTY_FOLDER = "rentnest/properties";

// Uploads an in-memory buffer (multer memoryStorage) — works on Vercel, which has no writable disk.
export const uploadImageBuffer = (
  buffer: Buffer,
  folder: string = PROPERTY_FOLDER,
): Promise<UploadApiResponse> =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "image",
        transformation: [{ width: 1600, crop: "limit", quality: "auto" }],
      },
      (error, result) => {
        if (error || !result) return reject(error ?? new Error("Upload failed"));
        resolve(result);
      },
    );
    stream.end(buffer);
  });

export const deleteImages = async (publicIds: string[]) => {
  if (!publicIds.length) return;
  // Best-effort: a Cloudinary failure should not block the DB operation.
  await Promise.allSettled(
    publicIds.map((id) => cloudinary.uploader.destroy(id)),
  );
};

export { cloudinary };
