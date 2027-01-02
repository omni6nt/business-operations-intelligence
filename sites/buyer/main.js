import { ready } from "./app.js";
import { startAssistant } from "./ask.js";
import { receive } from "./handoff.js";

await ready;
await receive();
await startAssistant();
