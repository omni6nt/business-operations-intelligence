// Starts the official browser runtime on the supplier's page.
const status = document.querySelector("#assistant-status");
try {
  const { boot } = await import("./runtime/index.js");
  await boot("#agent-app", {
    originUrl: new URL("./", import.meta.url).href,
    sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href,
  });
  const { llm_router: router } = await fetch(new URL("./agent-manifest.json", import.meta.url)).then((response) => response.json());
  status.textContent = router.publisher_funded ? "The assistant is ready." : "The assistant is ready. To chat with it, connect your own AI account below. The form above needs nothing.";
} catch (error) {
  status.textContent = "The assistant could not load. The rest of this page still works.";
  console.error(error);
}
