import { getHome } from "../home/service";
import { api, json, requireSession } from "../http";

export const homeHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getHome(s.user));
});
