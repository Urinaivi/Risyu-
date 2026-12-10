import { memoUpdateHandler, memoDeleteHandler } from "@/server/api/calendar";

export const dynamic = "force-dynamic";
export const PATCH = memoUpdateHandler;
export const DELETE = memoDeleteHandler;
