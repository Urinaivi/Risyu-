import { avatarHandler } from "@/server/api/me";

export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return avatarHandler((await ctx.params).id)(req);
}
