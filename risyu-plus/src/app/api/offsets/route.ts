import { offsetExecuteHandler, offsetListHandler } from "@/server/api/offsets";

export const dynamic = "force-dynamic";
export const GET = offsetListHandler;
export const POST = offsetExecuteHandler;
