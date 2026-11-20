import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { sensitiveStagedFile } from "./file-policy.mjs";

let files;
try {
  files = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\0").filter(Boolean);
} catch {
  console.error("Não foi possível examinar o índice Git. Execute na raiz de um repositório Git inicializado.");
  process.exit(1);
}
const secrets = [];
if (existsSync(".dev.vars")) {
  const vars = parseEnv(readFileSync(".dev.vars", "utf8"));
  for (const key of ["TOPDESK_API_TOKEN", "PORTAL_SESSION_SECRET", "PORTAL_USERS"]) if (vars[key]?.length >= 8) secrets.push(vars[key]);
}
const blocked = [];
for (const file of files) {
  let content;
  try { content = execFileSync("git", ["show", `:${file}`], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }); }
  catch { console.error(`Não foi possível examinar o arquivo preparado: ${file}`); process.exit(1); }
  if (sensitiveStagedFile(file, content, secrets)) blocked.push(file);
}
if (blocked.length) {
  console.error("Commit bloqueado: arquivos sensíveis ou credenciais no índice:\n" + blocked.map(f => "- " + f).join("\n"));
  process.exitCode = 1;
} else console.log(`Índice Git verificado: ${files.length} arquivo(s), sem ocorrências detectadas.`);
