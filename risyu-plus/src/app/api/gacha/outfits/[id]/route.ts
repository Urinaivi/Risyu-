import { gachaOutfitDeleteHandler, gachaOutfitPatchHandler } from "@/server/api/gacha";
export const dynamic = "force-dynamic";
export const PATCH = gachaOutfitPatchHandler;
export const DELETE = gachaOutfitDeleteHandler;
