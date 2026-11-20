import httpStatus from "http-status";
import { Prisma, PropertyStatus } from "../../../generated/prisma/client";

import AppError from "../../utils/AppError";
import { prisma } from "../../lib/prisma";
import { deleteImages, uploadImageBuffer } from "../../lib/cloudinary";
import { MAX_IMAGES_PER_PROPERTY } from "../../middleware/upload";

import {
  CreatePropertyPayload,
  UpdatePropertyPayload,
  IPropertyFilterParams,
  IPaginationOptions,
} from "./properties.interface";

const sortableFields = [
  "createdAt",
  "rentPrice",
  "bedrooms",
  "bathrooms",
  "areaSqft",
  "city",
] as const;

const imagesOrderBy: Prisma.PropertyImageOrderByWithRelationInput[] = [
  { isCover: "desc" },
  { order: "asc" },
];

const uploadFilesToCloudinary = async (files: Express.Multer.File[]) => {
  const results = await Promise.allSettled(
    files.map((file) => uploadImageBuffer(file.buffer)),
  );

  const uploaded = results.flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : [],
  );

  if (uploaded.length !== files.length) {
    // Roll back the partial upload so we don't leave orphans in Cloudinary.
    await deleteImages(uploaded.map((u) => u.public_id));
    throw new AppError(
      httpStatus.BAD_GATEWAY,
      "Failed to upload one or more images. Please try again.",
    );
  }

  return uploaded.map((u) => ({ url: u.secure_url, publicId: u.public_id }));
};

const findOwnedProperty = async (landlordId: string, propertyId: string) => {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, landlordId },
  });

  if (!property) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Property not found or access denied",
    );
  }

  return property;
};

const createPropertyIntoDB = async (
  landlordId: string,
  payload: CreatePropertyPayload,
  files: Express.Multer.File[] = [],
) => {
  const category = await prisma.category.findUnique({
    where: {
      id: payload.categoryId,
    },
  });

  if (!category) {
    throw new AppError(httpStatus.NOT_FOUND, "Category not found");
  }

  if (files.length > MAX_IMAGES_PER_PROPERTY) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `A property can have at most ${MAX_IMAGES_PER_PROPERTY} images`,
    );
  }

  const uploadedImages = files.length
    ? await uploadFilesToCloudinary(files)
    : [];

  try {
    return await prisma.property.create({
      data: {
        ...payload,
        landlordId,
        images: {
          create: uploadedImages.map((img, index) => ({
            ...img,
            order: index,
            isCover: index === 0,
          })),
        },
      },
      include: {
        images: { orderBy: imagesOrderBy },
        category: true,
        landlord: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    });
  } catch (error) {
    await deleteImages(uploadedImages.map((img) => img.publicId));
    throw error;
  }
};

const getAllPropertiesFromDB = async (
  filters: IPropertyFilterParams,
  pagination: IPaginationOptions,
) => {
  const {
    page = 1,
    limit = 10,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = pagination;

  const skip = (Number(page) - 1) * Number(limit);

  const andConditions: Prisma.PropertyWhereInput[] = [];

  if (filters.searchTerm) {
    andConditions.push({
      OR: [
        {
          title: {
            contains: filters.searchTerm,
            mode: "insensitive",
          },
        },
        {
          description: {
            contains: filters.searchTerm,
            mode: "insensitive",
          },
        },
        {
          address: {
            contains: filters.searchTerm,
            mode: "insensitive",
          },
        },
        {
          city: {
            contains: filters.searchTerm,
            mode: "insensitive",
          },
        },
      ],
    });
  }

  if (filters.city) {
    andConditions.push({
      city: {
        equals: filters.city,
        mode: "insensitive",
      },
    });
  }

  if (filters.division) {
    andConditions.push({
      division: {
        equals: filters.division,
        mode: "insensitive",
      },
    });
  }

  if (filters.categoryId) {
    andConditions.push({
      categoryId: filters.categoryId,
    });
  }

  if (filters.bedrooms !== undefined) {
    andConditions.push({
      bedrooms: Number(filters.bedrooms),
    });
  }

  if (filters.bathrooms !== undefined) {
    andConditions.push({
      bathrooms: Number(filters.bathrooms),
    });
  }

  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    andConditions.push({
      rentPrice: {
        ...(filters.minPrice !== undefined && {
          gte: Number(filters.minPrice),
        }),
        ...(filters.maxPrice !== undefined && {
          lte: Number(filters.maxPrice),
        }),
      },
    });
  }

  andConditions.push({
    availabilityStatus: PropertyStatus.AVAILABLE,
  });

  const whereConditions: Prisma.PropertyWhereInput = {
    AND: andConditions,
  };

  const orderByField = sortableFields.includes(
    sortBy as (typeof sortableFields)[number],
  )
    ? sortBy
    : "createdAt";

  const properties = await prisma.property.findMany({
    where: whereConditions,
    skip,
    take: Number(limit),
    orderBy: {
      [orderByField]: sortOrder,
    },
    include: {
      images: {
        orderBy: imagesOrderBy,
        take: 1,
        select: { id: true, url: true, isCover: true },
      },
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      landlord: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
      _count: {
        select: {
          reviews: true,
        },
      },
    },
  });

  const total = await prisma.property.count({
    where: whereConditions,
  });

  return {
    meta: {
      page: Number(page),
      limit: Number(limit),
      total,
    },
    data: properties,
  };
};

const getSinglePropertyFromDB = async (id: string) => {
  const property = await prisma.property.findUnique({
    where: {
      id,
    },
    include: {
      images: { orderBy: imagesOrderBy },
      category: true,
      landlord: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
      reviews: {
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!property) {
    throw new AppError(httpStatus.NOT_FOUND, "Property not found");
  }

  return property;
};

const getMyPropertiesFromDB = async (landlordId: string) => {
  const properties = await prisma.property.findMany({
    where: {
      landlordId,
    },
    include: {
      images: { orderBy: imagesOrderBy },
      category: true,
      _count: {
        select: {
          rentalRequests: true,
          reviews: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return properties;
};

const updatePropertyIntoDB = async (
  landlordId: string,
  propertyId: string,
  payload: UpdatePropertyPayload,
) => {
  const property = await prisma.property.findFirst({
    where: {
      id: propertyId,
      landlordId,
    },
  });

  if (!property) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Property not found or access denied",
    );
  }

  if (payload.categoryId) {
    const category = await prisma.category.findUnique({
      where: {
        id: payload.categoryId,
      },
    });

    if (!category) {
      throw new AppError(httpStatus.NOT_FOUND, "Category not found");
    }
  }

  const updatedProperty = await prisma.property.update({
    where: {
      id: propertyId,
    },
    data: payload,
    include: {
      images: { orderBy: imagesOrderBy },
      category: true,
      landlord: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
  });

  return updatedProperty;
};

const deletePropertyFromDB = async (landlordId: string, propertyId: string) => {
  await findOwnedProperty(landlordId, propertyId);

  const images = await prisma.propertyImage.findMany({
    where: { propertyId },
    select: { publicId: true },
  });

  await prisma.property.delete({
    where: {
      id: propertyId,
    },
  });

  await deleteImages(images.map((img) => img.publicId));

  return null;
};

const getPropertyImages = (propertyId: string) =>
  prisma.propertyImage.findMany({
    where: { propertyId },
    orderBy: imagesOrderBy,
  });

const addPropertyImagesIntoDB = async (
  landlordId: string,
  propertyId: string,
  files: Express.Multer.File[],
) => {
  if (!files.length) {
    throw new AppError(httpStatus.BAD_REQUEST, "No images provided");
  }

  await findOwnedProperty(landlordId, propertyId);

  const existing = await prisma.propertyImage.findMany({
    where: { propertyId },
    select: { order: true, isCover: true },
  });

  if (existing.length + files.length > MAX_IMAGES_PER_PROPERTY) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `A property can have at most ${MAX_IMAGES_PER_PROPERTY} images. It already has ${existing.length}.`,
    );
  }

  const uploadedImages = await uploadFilesToCloudinary(files);

  const startOrder = existing.length
    ? Math.max(...existing.map((img) => img.order)) + 1
    : 0;
  const hasCover = existing.some((img) => img.isCover);

  try {
    await prisma.propertyImage.createMany({
      data: uploadedImages.map((img, index) => ({
        ...img,
        propertyId,
        order: startOrder + index,
        isCover: !hasCover && index === 0,
      })),
    });
  } catch (error) {
    await deleteImages(uploadedImages.map((img) => img.publicId));
    throw error;
  }

  return getPropertyImages(propertyId);
};

const deletePropertyImageFromDB = async (
  landlordId: string,
  propertyId: string,
  imageId: string,
) => {
  await findOwnedProperty(landlordId, propertyId);

  const image = await prisma.propertyImage.findFirst({
    where: { id: imageId, propertyId },
  });

  if (!image) {
    throw new AppError(httpStatus.NOT_FOUND, "Image not found");
  }

  await prisma.$transaction(async (tx) => {
    await tx.propertyImage.delete({ where: { id: imageId } });

    // If the cover was removed, promote the next image.
    if (image.isCover) {
      const next = await tx.propertyImage.findFirst({
        where: { propertyId },
        orderBy: { order: "asc" },
      });
      if (next) {
        await tx.propertyImage.update({
          where: { id: next.id },
          data: { isCover: true },
        });
      }
    }
  });

  await deleteImages([image.publicId]);

  return getPropertyImages(propertyId);
};

const setCoverImageIntoDB = async (
  landlordId: string,
  propertyId: string,
  imageId: string,
) => {
  await findOwnedProperty(landlordId, propertyId);

  const image = await prisma.propertyImage.findFirst({
    where: { id: imageId, propertyId },
  });

  if (!image) {
    throw new AppError(httpStatus.NOT_FOUND, "Image not found");
  }

  await prisma.$transaction([
    prisma.propertyImage.updateMany({
      where: { propertyId, isCover: true },
      data: { isCover: false },
    }),
    prisma.propertyImage.update({
      where: { id: imageId },
      data: { isCover: true },
    }),
  ]);

  return getPropertyImages(propertyId);
};

export const PropertyService = {
  createPropertyIntoDB,
  getAllPropertiesFromDB,
  getSinglePropertyFromDB,
  getMyPropertiesFromDB,
  updatePropertyIntoDB,
  deletePropertyFromDB,
  addPropertyImagesIntoDB,
  deletePropertyImageFromDB,
  setCoverImageIntoDB,
};
