import { gachaAlbumDeleteHandler, gachaAlbumGetHandler } from "@/server/api/gacha";
export const dynamic = "force-dynamic";
export const GET = gachaAlbumGetHandler;
export const DELETE = gachaAlbumDeleteHandler;
