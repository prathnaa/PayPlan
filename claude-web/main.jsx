import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../src/index.css";
import { installMemoryStorage } from "./storage";
import ArtifactGate from "./ArtifactGate";

installMemoryStorage();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ArtifactGate />
  </StrictMode>
);
