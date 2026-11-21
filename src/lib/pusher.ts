import Pusher from "pusher";
import config from "../config";

export const pusher = new Pusher({
  appId: config.pusher.appId,
  key: config.pusher.key,
  secret: config.pusher.secret,
  cluster: config.pusher.cluster,
  useTLS: true,
});

// Each user listens on their own private channel. Private channels require
// the client to be authorized via POST /api/notifications/pusher/auth.
export const userChannel = (userId: string) => `private-user-${userId}`;

export const PUSHER_EVENTS = {
  NEW_NOTIFICATION: "new-notification",
} as const;
