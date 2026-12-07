import { periodUpdateHandler, periodDeleteHandler } from "@/server/api/calendar";

export const dynamic = "force-dynamic";
export const PATCH = periodUpdateHandler;
export const DELETE = periodDeleteHandler;
