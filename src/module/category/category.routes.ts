import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/auth";

import { categoryController } from "./category.controller";

const router = Router();

router.post("/", auth(Role.ADMIN), categoryController.createCategory);

router.get("/", categoryController.getAllCategories);

router.get("/:id", categoryController.getSingleCategory);

router.patch("/:id", auth(Role.ADMIN), categoryController.updateCategory);

router.delete("/:id", auth(Role.ADMIN), categoryController.deleteCategory);

export const categoryRoutes = router;
