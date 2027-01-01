import { ready } from "./app.js";
import { startAssistant } from "./ask.js";

await ready;
await startAssistant();
