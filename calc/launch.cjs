const path = require("path"),
  fs = require("fs");
const log = fs.openSync(path.join(__dirname, "startup.log"), "a");
require("child_process")
  .spawn(
    (process.platform === "win32" ? path.join(__dirname, ".venv", "Scripts", "python.exe") : (fs.existsSync(path.join(__dirname, ".venv", "bin", "python3")) ? path.join(__dirname, ".venv", "bin", "python3") : path.join(__dirname, ".venv", "bin", "python"))),
    ["-X", "utf8", "-u", path.join(__dirname, "service.py")],
    {
      cwd: __dirname,
      windowsHide: true,
      detached: true,
      stdio: ["ignore", log, log],
    },
  )
  .unref();
