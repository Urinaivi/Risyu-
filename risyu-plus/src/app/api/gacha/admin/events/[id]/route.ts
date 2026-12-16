import { gachaAdminEventHandler } from "@/server/api/gacha";
export const dynamic = "force-dynamic";
export const PATCH = gachaAdminEventHandler("PATCH");
export const DELETE = gachaAdminEventHandler("DELETE");
