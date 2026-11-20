import { Router } from "express";
import { Role } from "../../../generated/prisma/client";
import { auth } from "../../middleware/auth";
import { MAX_IMAGES_PER_PROPERTY, upload } from "../../middleware/upload";
import { PropertyController } from "./properties.controller";
const router = Router();
router.get("/", PropertyController.getAllProperties);
router.get(
  "/my-properties",
  auth(Role.LANDLORD),
  PropertyController.getMyProperties,
);
router.get("/:id", PropertyController.getSingleProperty);
router.post(
  "/",
  auth(Role.LANDLORD),
  upload.array("images", MAX_IMAGES_PER_PROPERTY),
  PropertyController.createProperty,
);
router.patch("/:id", auth(Role.LANDLORD), PropertyController.updateProperty);
router.delete("/:id", auth(Role.LANDLORD), PropertyController.deleteProperty);

// Images
router.post(
  "/:id/images",
  auth(Role.LANDLORD),
  upload.array("images", MAX_IMAGES_PER_PROPERTY),
  PropertyController.addPropertyImages,
);
router.patch(
  "/:id/images/:imageId/cover",
  auth(Role.LANDLORD),
  PropertyController.setCoverImage,
);
router.delete(
  "/:id/images/:imageId",
  auth(Role.LANDLORD),
  PropertyController.deletePropertyImage,
);
export const propertyRoutes = router;
