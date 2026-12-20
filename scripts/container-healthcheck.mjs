import { get } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dependencyStates = new Set([
  "ready",
  "not_configured",
  "schema_missing",
  "unreachable"
]);

/** Liveness, not readiness: dependency failure must not hide a responsive app. */
export function checkLiveness(url = "http://127.0.0.1:3000/api/health", timeoutMs = 8000) {
  return new Promise((resolveResult) => {
    let settled = false;
    let response;
    let deadline;
    const finish = (healthy) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      response?.destroy();
      request.destroy();
      resolveResult(healthy);
    };
    const request = get(url, (incoming) => {
      response = incoming;
      if (incoming.statusCode !== 200) {
        finish(false);
        return;
      }
      let body = "";
      let bytes = 0;
      incoming.setEncoding("utf8");
      incoming.on("data", (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 16384) {
          finish(false);
          return;
        }
        body += chunk;
      });
      incoming.on("error", () => finish(false));
      incoming.on("aborted", () => finish(false));
      incoming.on("end", () => {
        try {
          const data = JSON.parse(body);
          finish(
            data?.app === "jamly" &&
              typeof data.ok === "boolean" &&
              dependencyStates.has(data.supabase?.status)
          );
        } catch {
          finish(false);
        }
      });
    });
    request.on("error", () => finish(false));
    deadline = setTimeout(() => finish(false), timeoutMs);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = (await checkLiveness()) ? 0 : 1;
}
