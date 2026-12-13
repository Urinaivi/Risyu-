import { letterEditHandler, letterGetHandler } from "@/server/api/letters";

export const dynamic = "force-dynamic";
export const GET = letterGetHandler;
export const PATCH = letterEditHandler;
