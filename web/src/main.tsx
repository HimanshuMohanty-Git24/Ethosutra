import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { api } from "./api";
import { V3App } from "./V3App";
import { v3 } from "./v3api";
import "./styles.css";

// Hash routes: #/run/<dir> is a V2 universe (App), #/v3/<run_id> a V3 run (DRISHTI). With no route and no V2
// runs, open the first V3 run.
function Root() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    if (window.location.hash.startsWith("#/run/") || window.location.hash.startsWith("#/v3")) return;
    Promise.all([api.runs(), v3.runs()])
      .then(([a, b]) => {
        if (!a.runs.length && b.runs.length) window.location.replace(`#/v3/${encodeURIComponent(b.runs[0].run_id)}`);
      })
      .catch(() => undefined);
  }, []);
  return hash.startsWith("#/v3") ? <V3App hash={hash} /> : <App />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
