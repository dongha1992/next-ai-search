import { db } from ".";
import { chats, messages, requests, users } from "./schema";
import type { Message } from "ai";
import { eq, and, gte, count } from "drizzle-orm";

export const upsertChat = async (opts: {
  userId: string;
  chatId: string;
  title: string;
  messages: Message[];
}) => {
  const { userId, chatId, title, messages: newMessages } = opts;

  const existingChat = await db.query.chats.findFirst({
    where: eq(chats.id, chatId),
  });

  if (existingChat) {
    if (existingChat.userId !== userId) {
      throw new Error("Chat ID already exists under a different user");
    }
    await db.delete(messages).where(eq(messages.chatId, chatId));
  } else {
    await db.insert(chats).values({
      id: chatId,
      userId,
      title,
    });
  }

  await db.insert(messages).values(
    newMessages.map((message, index) => ({
      id: crypto.randomUUID(),
      chatId,
      role: message.role,
      parts: message.parts,
      order: index,
    }))
  );

  return { id: chatId };
};

export const getChat = async (opts: { userId: string; chatId: string }) => {
  const { userId, chatId } = opts;

  const chat = await db.query.chats.findFirst({
    where: and(eq(chats.id, chatId), eq(chats.userId, userId)),
    with: {
      messages: {
        orderBy: (messages, { asc }) => [asc(messages.order)],
      },
    },
  });

  if (!chat) {
    return null;
  }

  return {
    ...chat,
    messages: chat.messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.parts,
    })),
  };
};

export const getChats = async (opts: { userId: string }) => {
  const { userId } = opts;

  return await db.query.chats.findMany({
    where: eq(chats.userId, userId),
    orderBy: (chats, { desc }) => [desc(chats.updatedAt)],
  });
};

export const checkDailyRequestLimit = async (opts: { userId: string }) => {
  const { userId } = opts;

  // Check if user is admin
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (user?.isAdmin) {
    return { allowed: true, count: 0, isAdmin: true };
  }

  // Get today's date at midnight
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Count requests made today
  const requestCount = await db
    .select({ count: count() })
    .from(requests)
    .where(and(eq(requests.userId, userId), gte(requests.createdAt, today)));

  const dailyLimit = 5;
  const currentCount = requestCount[0]?.count || 0;

  return {
    allowed: currentCount < dailyLimit,
    count: currentCount,
    limit: dailyLimit,
    isAdmin: false,
  };
};

export const recordRequest = async (opts: {
  userId: string;
  requestType?: string;
}) => {
  const { userId, requestType = "chat" } = opts;

  await db.insert(requests).values({
    userId,
    requestType,
  });
};
