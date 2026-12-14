import { pointsExchangeHandler, pointsTicketsHandler } from "@/server/api/points";

export const dynamic = "force-dynamic";
export const GET = pointsTicketsHandler;
export const POST = pointsExchangeHandler;
