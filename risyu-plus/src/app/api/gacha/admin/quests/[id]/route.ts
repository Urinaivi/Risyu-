import { gachaAdminQuestHandler } from "@/server/api/gacha";

export const dynamic = "force-dynamic";
export const PATCH = gachaAdminQuestHandler("PATCH");
export const DELETE = gachaAdminQuestHandler("DELETE");
