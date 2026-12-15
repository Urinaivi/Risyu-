import { gachaSettingsGetHandler, gachaSettingsPutHandler } from "@/server/api/gacha";

export const dynamic = "force-dynamic";
export const GET = gachaSettingsGetHandler;
export const PUT = gachaSettingsPutHandler;
