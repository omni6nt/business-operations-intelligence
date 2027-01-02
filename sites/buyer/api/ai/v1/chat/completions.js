import { answerChat } from "../../../../lib-ai-router.js";

const ORIGINS = ["{{origin_buyer}}", "{{origin_supplier}}", "{{origin_second}}", "{{origin_third}}"];

export default async function handler(request, response) {
  response.setHeader("Vary", "Origin");
  response.setHeader("Cache-Control", "no-store");
  if (ORIGINS.includes(request.headers.origin)) {
    response.setHeader("Access-Control-Allow-Origin", request.headers.origin);
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (request.method === "OPTIONS") return response.status(204).end();
  if (request.method !== "POST") return response.status(405).end();
  const answer = await answerChat({ headers: request.headers, body: request.body, origins: ORIGINS, env: process.env });
  if (!answer.stream) {
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    return response.status(answer.status).send(answer.text);
  }
  response.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
  for await (const part of answer.stream) response.write(part);
  return response.end();
}
