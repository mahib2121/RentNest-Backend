import bcrypt from "bcryptjs";

import httpStatus from "http-status";
import { Role } from "../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import AppError from "../../utils/AppError";
import { RegisterUserPayload } from "./user.interface";

const registerUserIntoDB = async (payload: RegisterUserPayload) => {
  const { name, email, password, phone, profileImage } = payload;

  // Only TENANT or LANDLORD can be chosen at signup. ADMIN accounts must be
  // created directly in the database, never through the public endpoint.
  const allowedSignupRoles: Role[] = [Role.TENANT, Role.LANDLORD];
  const role = payload.role ?? Role.TENANT;

  if (!allowedSignupRoles.includes(role)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Role must be either TENANT or LANDLORD",
    );
  }

  const isUserExist = await prisma.user.findUnique({
    where: { email },
  });

  if (isUserExist) {
    throw new Error("User with this email already exists.");
  }

  const hashedPassword = await bcrypt.hash(
    password,
    parseInt(config.bcrypt_salt_round),
  );

  const createdUser = await prisma.user.create({
    data: {
      name,
      email,
      password: hashedPassword,
      phone,
      role,
      profileImage,
    },
    omit: {
      password: true,
    },
  });

  return createdUser;
};

const getMyProfileFromDB = async (userId: string) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: {
      id: userId,
    },
    omit: {
      password: true,
    },
  });

  return user;
};

export const userService = {
  registerUserIntoDB,
  getMyProfileFromDB,
};
