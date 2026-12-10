import { wishCreateHandler, wishListHandler } from "@/server/api/wishes";

export const dynamic = "force-dynamic";
export const GET = wishListHandler;
export const POST = wishCreateHandler;
