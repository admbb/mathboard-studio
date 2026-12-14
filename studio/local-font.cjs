const fs = require("fs");
const target = "../usr/share/nginx/html/assets/index-CHkX3_bi.css";
const data = fs.readFileSync(target, "utf8");
if (data.includes("digitaloceanspaces.com/oss/fonts/Assistant")) {
  const backup = "../before-notebook-20261215/index-CHkX3_bi.css";
  if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  const next = data.replace(
    /@font-face\{font-family:Assistant;src:url\(https:[^}]*?font-weight:(\d+);[^}]*\}/g,
    (_, n) => {
      const bytes = fs.readFileSync(
        "node_modules/@fontsource/assistant/files/assistant-latin-" +
          n +
          "-normal.woff2",
      );
      return (
        "@font-face{font-family:Assistant;src:url(data:font/woff2;base64," +
        bytes.toString("base64") +
        ') format("woff2");font-weight:' +
        n +
        ";font-style:normal;font-display:swap}"
      );
    },
  );
  if (next.includes("digitaloceanspaces.com/oss/fonts/Assistant"))
    throw Error("Unexpected font stylesheet");
  fs.writeFileSync(target, next);
}
