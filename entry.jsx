import { createRoot } from "react-dom/client";
import { ExcaliMath } from "./src/ui/ExcaliMath";
import "katex/dist/katex.min.css";
const host = document.createElement("div");
host.id = "excalimath";
document.title = "MathBoard Studio";
document.body.append(host);
const root = createRoot(host);
for (const ev of [
  "keydown",
  "keyup",
  "keypress",
  "paste",
  "copy",
  "cut",
  "wheel",
])
  host.addEventListener(ev, (e) => {
    if (
      ev === "keydown" &&
      (e.ctrlKey || e.metaKey) &&
      ["z", "y"].includes(e.key.toLowerCase()) &&
      !e.target.closest("textarea,input,math-field,[contenteditable]")
    )
      return;
    e.stopPropagation();
  });
let prev, theme;
setInterval(() => {
  const api = window.__mathBoard;
  if (!api) return;
  const next = api.getAppState().theme;
  if (api !== prev || theme !== next) {
    prev = api;
    theme = next;
    root.render(<ExcaliMath excalidrawAPI={api} theme={theme} />);
  }
}, 350);
