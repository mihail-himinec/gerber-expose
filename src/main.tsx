import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./i18n";
import { initClipper } from "./lib/cam/clipperKernel";
import { applyTheme, readStoredTheme } from "./lib/ui/themes";

applyTheme(readStoredTheme());

const root = document.getElementById("root") as HTMLElement;

void initClipper()
  .then(() => {
    ReactDOM.createRoot(root).render(
      <React.StrictMode>
        <I18nProvider>
          <App />
        </I18nProvider>
      </React.StrictMode>,
    );
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    root.textContent = `Clipper kernel failed to load: ${message}`;
  });
