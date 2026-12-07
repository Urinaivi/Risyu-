import { deleteDebtHandler, getDebtHandler, updateDebtHandler } from "@/server/api/money";

export const dynamic = "force-dynamic";
export const GET = getDebtHandler;
export const PATCH = updateDebtHandler;
export const DELETE = deleteDebtHandler;
