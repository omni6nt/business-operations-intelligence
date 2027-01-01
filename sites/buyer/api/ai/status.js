// Says whether this site can pay for AI right now. It never says how.
import { canAnswer } from "../../lib-ai-router.js";

export default async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  return response.status(200).json({ ready: await canAnswer(request.headers, process.env) });
}
