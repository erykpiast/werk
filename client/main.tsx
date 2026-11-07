import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { bootPlace, loadIndex, loadPlace, projectName, sendWrite, tokenOf } from "./boot";
import { connectLive } from "./live";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no root element");

const project = projectName(document);
const token = tokenOf(document);
const initial = bootPlace(window, window.localStorage, project);

createRoot(root).render(
  <StrictMode>
    <App
      project={project}
      initial={initial}
      load={(place) => loadPlace(place)}
      loadIndex={() => loadIndex()}
      connect={(handlers) => connectLive(handlers)}
      storage={window.localStorage}
      onReload={() => window.location.reload()}
      send={(path, body) => sendWrite(token, path, body)}
    />
  </StrictMode>,
);
