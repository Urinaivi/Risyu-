import { gachaExchangeCreateHandler, gachaExchangeListHandler } from "@/server/api/gacha";
export const dynamic = "force-dynamic";
export const GET = gachaExchangeListHandler;
export const POST = gachaExchangeCreateHandler;
