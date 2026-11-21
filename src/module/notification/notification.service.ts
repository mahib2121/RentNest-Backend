import { prisma } from "../../lib/prisma";
import { pusher, PUSHER_EVENTS, userChannel } from "../../lib/pusher";
import AppError from "../../utils/AppError";
import { ICreateNotification } from "./notification.interface";

// Saves the notification (so it shows up later even if the user was offline)
// and pushes it to the user's private channel in real time.
const notify = async (payload: ICreateNotification) => {
  const notification = await prisma.notification.create({
    data: {
      userId: payload.userId,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      data: payload.data as any,
    },
  });

  try {
    // Awaited on purpose: on Vercel the function may be frozen right after
    // the response is sent, which would drop an un-awaited trigger.
    await pusher.trigger(
      userChannel(payload.userId),
      PUSHER_EVENTS.NEW_NOTIFICATION,
      notification,
    );
  } catch (error) {
    // A Pusher outage must not break the action that caused the notification.
    console.error("Pusher trigger failed:", error);
  }

  return notification;
};

const getMyNotifications = async (userId: string) => {
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return { notifications, unreadCount };
};

const markAsRead = async (userId: string, notificationId: string) => {
  const { count } = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { isRead: true },
  });

  if (count === 0) {
    throw new AppError(404, "Notification not found");
  }
};

const markAllAsRead = async (userId: string) => {
  return prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
};

// Authorizes a Pusher private-channel subscription. A user may only
// subscribe to their own channel.
const authorizeChannel = (
  userId: string,
  socketId: string,
  channelName: string,
) => {
  if (!socketId || !channelName) {
    throw new AppError(400, "socket_id and channel_name are required");
  }

  if (channelName !== userChannel(userId)) {
    throw new AppError(403, "You cannot subscribe to this channel");
  }

  return pusher.authorizeChannel(socketId, channelName);
};

export const notificationService = {
  notify,
  getMyNotifications,
  markAsRead,
  markAllAsRead,
  authorizeChannel,
};
