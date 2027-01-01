// Says whether this site is paying for AI right now. It never says how.
import { provider } from "../../lib-ai-router.js";

export default function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  return response.status(200).json({ ready: provider(request.headers, process.env) !== null });
}
