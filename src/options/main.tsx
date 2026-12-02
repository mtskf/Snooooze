import React from "react";
import ReactDOM from "react-dom/client";
import Options from "./Options";
import { OptionsErrorBoundary } from "./OptionsErrorBoundary";
import "@/index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <OptionsErrorBoundary>
      <Options />
    </OptionsErrorBoundary>
  </React.StrictMode>,
);
