// shared/core.js 를 웹과 Functions 로 복사
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
for (const to of ["public/core.js", "functions/lib/core.js"]) copyFileSync(root + "shared/core.js", root + to);
console.log("core.js synced");
