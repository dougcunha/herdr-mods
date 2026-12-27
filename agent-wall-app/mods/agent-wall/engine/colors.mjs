// hc read supplies the text. A read-only observer supplies colors for matching rows.
// Stop after the initial redraw, even if the terminal keeps producing output.
import { spawn } from "node:child_process";
import { coloredRows } from "../colors.js";

function observe(address) {
  return new Promise((resolve) => {
    const child = spawn("hc", ["attach", "--observe", "--", address], {
      windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
    });
    let frame = "", quiet;
    const stop = () => child.kill();
    const deadline = setTimeout(stop, 1200);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      frame += chunk;
      clearTimeout(quiet);
      if (frame.length > 512000) stop();
      else quiet = setTimeout(stop, 40);
    });
    child.on("error", () => resolve([]));
    child.on("close", () => {
      clearTimeout(deadline);
      clearTimeout(quiet);
      const start = frame.lastIndexOf("\x1b[H");
      resolve(start < 0 ? [] : coloredRows(frame.slice(start + 3)).slice(-80));
    });
  });
}

const addresses = JSON.parse(process.argv[2]);
console.log(JSON.stringify(await Promise.all(addresses.map(observe))));
