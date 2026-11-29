import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AppProvider } from "./context.jsx";
// Fonts are bundled with the app (no Google request, works offline): Roboto like YouTube, Noto Sans Tamil for Tamil text
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "@fontsource/noto-sans-tamil/400.css";
import "@fontsource/noto-sans-tamil/500.css";
import "@fontsource/noto-sans-tamil/700.css";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter>
);
