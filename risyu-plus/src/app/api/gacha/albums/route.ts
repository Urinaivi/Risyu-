import { gachaAlbumCreateHandler, gachaAlbumListHandler } from "@/server/api/gacha";
export const dynamic = "force-dynamic";
export const GET = gachaAlbumListHandler;
export const POST = gachaAlbumCreateHandler;
