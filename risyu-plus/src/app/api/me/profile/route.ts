import { profileGetHandler, profileUpdateHandler } from "@/server/api/me";

export const dynamic = "force-dynamic";
export const GET = profileGetHandler;
export const PATCH = profileUpdateHandler;
