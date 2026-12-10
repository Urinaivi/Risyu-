import { wishDeleteHandler, wishGetHandler, wishUpdateHandler } from "@/server/api/wishes";

export const dynamic = "force-dynamic";
export const GET = wishGetHandler;
export const PATCH = wishUpdateHandler;
export const DELETE = wishDeleteHandler;
