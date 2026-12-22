import "./styles.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root was not found.");
}

const originalMeasure =
  import.meta.env.DEV &&
  typeof performance !== "undefined" &&
  typeof performance.measure === "function"
    ? performance.measure
    : null;

if (originalMeasure) {
  // React 19.2's dev-only Component Tracks walk every changed prop before
  // calling performance.measure(). During MPR scrubbing those props include
  // multi-MB slice buffers, producing multi-second pointer stalls in dev.
  // Hide measure before ReactDOM initializes so those tracks stay disabled.
  Object.defineProperty(performance, "measure", {
    configurable: true,
    value: undefined,
  });
}

// A lazy chunk from an older deploy is gone: reload once for the new one.
// Same guard key as src/app/ErrorBoundary.tsx; a second failure is shown.
window.addEventListener("vite:preloadError", (event) => {
  try {
    if (sessionStorage.getItem("cbcter:chunk-reload")) return;
    sessionStorage.setItem("cbcter:chunk-reload", String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

const [
  { default: React },
  ReactDOM,
  { default: App },
  { getEmbeddedHost },
] = await Promise.all([
  import("react"),
  import("react-dom/client"),
  import("./App"),
  import("./app/sources/embeddedHost"),
]);

if (originalMeasure) {
  Object.defineProperty(performance, "measure", {
    configurable: true,
    value: originalMeasure,
  });
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // The service worker injects the COOP/COEP headers that make the page
  // cross-origin isolated (required for SharedArrayBuffer / threaded wasm) on
  // hosts that can't send them, e.g. GitHub Pages. On the very first visit the
  // worker isn't controlling the document yet, so once it takes over we reload
  // once to pick up the isolated context. The sessionStorage guard prevents a
  // reload loop on browsers where isolation can't be achieved.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (window.crossOriginIsolated) return;
    // An embedding page already sent its scan; the next opening is isolated.
    if (getEmbeddedHost()) return;
    if (sessionStorage.getItem("coiReloaded")) return;
    sessionStorage.setItem("coiReloaded", "1");
    window.location.reload();
  });

  const register = () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    });
  };
  // The imports above usually outlast the page load, so the event may be past.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
