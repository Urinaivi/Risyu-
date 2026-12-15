import { createGasRouteHandler, listGasRoutesHandler } from "@/server/api/gas-routes";

export const dynamic = "force-dynamic";
export const GET = listGasRoutesHandler;
export const POST = createGasRouteHandler;
