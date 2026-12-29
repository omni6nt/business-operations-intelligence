// Starts the official browser runtime on the supplier's page.
const status = document.querySelector("#assistant-status");
try {
  const { boot } = await import("./runtime/index.js");
  await boot("#agent-app", {
    originUrl: new URL("./", import.meta.url).href,
    sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href,
  });
  status.textContent = "The assistant is ready.";
} catch (error) {
  status.textContent = "The assistant could not load. The rest of this page still works.";
  console.error(error);
}
