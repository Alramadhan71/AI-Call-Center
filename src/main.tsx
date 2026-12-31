import "@fontsource-variable/alexandria";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { I18nProvider } from "./i18n";
import "./styles.css";
import { ToastProvider } from "./ui";

createRoot(document.getElementById("root")!).render(<I18nProvider><ToastProvider><App /></ToastProvider></I18nProvider>);
