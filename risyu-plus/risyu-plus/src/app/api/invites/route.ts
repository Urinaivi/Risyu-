import { inviteCreateHandler, inviteInfoHandler, inviteRevokeHandler } from "@/server/api/auth";

export const dynamic = "force-dynamic";
export const GET = inviteInfoHandler;
export const POST = inviteCreateHandler;
export const DELETE = inviteRevokeHandler;
