import { letterCreateHandler, letterListHandler } from "@/server/api/letters";

export const dynamic = "force-dynamic";
export const GET = letterListHandler;
export const POST = letterCreateHandler;
