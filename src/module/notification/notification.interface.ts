import { NotificationType } from "../../../generated/prisma/enums";

export interface ICreateNotification {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Record<string, unknown>;
}
