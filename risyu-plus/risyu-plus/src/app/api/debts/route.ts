import { createDebtHandler, listDebtsHandler } from "@/server/api/money";

export const dynamic = "force-dynamic";
export const GET = listDebtsHandler;
export const POST = createDebtHandler;
