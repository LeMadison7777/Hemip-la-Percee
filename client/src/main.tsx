import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./index.css";
import "./community.css";
import "./account.css";
import { registerServiceWorker } from "./lib/service-worker";

if (document.readyState === "complete") registerServiceWorker();
else window.addEventListener("load", registerServiceWorker);

createRoot(document.getElementById("root")!).render(<ErrorBoundary><App /></ErrorBoundary>);
