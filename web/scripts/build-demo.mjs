import { spawnSync } from "node:child_process";

// The public demo: a static build in out/.
process.env.NEXT_PUBLIC_DATA_SOURCE = "demo";
const run = spawnSync("npx next build", { stdio: "inherit", shell: true });
process.exit(run.status ?? 1);
