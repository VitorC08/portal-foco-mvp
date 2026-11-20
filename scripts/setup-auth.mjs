import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline/promises";

if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Execute este comando em um terminal interativo. A senha não será exibida.");
const file = new URL("../.dev.vars", import.meta.url);
const source = readFileSync(file, "utf8");
const vars = parseEnv(source);
const map = JSON.parse(vars.TOPDESK_OPERATOR_MAP || "{}");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const login = (await rl.question("Login do portal: ")).trim();
const operators = (await rl.question("Operadores permitidos (logins separados por vírgula): ")).split(",").map(s => s.trim()).filter(Boolean);
rl.close();
if (!map || typeof map !== "object" || Array.isArray(map) || !/^[a-zA-Z0-9][a-zA-Z0-9._@-]{0,99}$/.test(login) || !operators.length || operators.length > 64 || operators.some(op => !/^[a-zA-Z0-9][a-zA-Z0-9._@-]{0,99}$/.test(op) || !Object.hasOwn(map, op))) throw new Error("Login inválido ou operador não cadastrado no TOPDESK_OPERATOR_MAP.");
function password(prompt) {
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let text = "";
    const wasRaw = process.stdin.isRaw;
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const cleanup = () => { process.stdin.off("data", onData); process.stdin.setRawMode(wasRaw); process.stdin.pause(); process.stdout.write("\n"); };
    function onData(chunk) {
      for (const char of chunk.toString("utf8")) {
        if (char === "\u0003") { cleanup(); reject(new Error("Cancelado")); return; }
        if (char === "\r" || char === "\n") { cleanup(); resolve(text); return; }
        if (char === "\u007f" || char === "\b") text = text.slice(0, -1);
        else if (char >= " ") text += char;
      }
    }
    process.stdin.on("data", onData);
  });
}
const chosen = await password("Senha (mínimo 15 caracteres): ");
if (chosen.length < 15 || chosen.length > 256) throw new Error("Use entre 15 e 256 caracteres.");
if (chosen !== await password("Confirme a senha: ")) throw new Error("As senhas não coincidem.");
const salt = randomBytes(16).toString("hex");
const hash = scryptSync(chosen, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }).toString("hex");
const users = JSON.parse(vars.PORTAL_USERS || "{}");
if (!users || typeof users !== "object" || Array.isArray(users)) throw new Error("PORTAL_USERS inválido.");
Object.defineProperty(users, login, { value: { passwordHash: `scrypt$${salt}$${hash}`, operators }, enumerable: true, configurable: true, writable: true });
const updates = {
  PORTAL_USERS: JSON.stringify(users),
  PORTAL_SESSION_SECRET: vars.PORTAL_SESSION_SECRET || randomBytes(32).toString("hex"),
  PORTAL_ORIGIN: vars.PORTAL_ORIGIN || "http://127.0.0.1:5173",
};
if (Object.keys(users).length > 64) throw new Error("O MVP admite até 64 contas.");
if (!/^[a-f0-9]{64,}$/.test(updates.PORTAL_SESSION_SECRET)) throw new Error("PORTAL_SESSION_SECRET inválido. Use pelo menos 32 bytes aleatórios em hexadecimal.");
const origin = new URL(updates.PORTAL_ORIGIN);
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
if (origin.origin !== updates.PORTAL_ORIGIN || origin.username || origin.password || (origin.protocol !== "https:" && !(loopback && origin.protocol === "http:"))) throw new Error("PORTAL_ORIGIN inválido. Use a origem HTTPS ou HTTP de loopback, sem barra final.");
// Single quotes keep JSON quotes and literal dollar signs intact in dotenv files.
let result = source;
for (const [key, value] of Object.entries(updates)) {
  if (/[\r\n']/.test(value)) throw new Error("Configuração de acesso contém caracteres inválidos.");
  const pattern = new RegExp(`^(?:export\\s+)?${key}\\s*=.*(?:\\r?\\n|$)`, "gm");
  result = result.replace(pattern, "").trimEnd() + `\n${key}='${value}'\n`;
}
for (const [key, value] of Object.entries(updates)) if (parseEnv(result)[key] !== value) throw new Error("Não foi possível preservar o formato das variáveis. Revise .dev.vars.");
for (const key of ["TOPDESK_BASE_URL", "TOPDESK_API_USER", "TOPDESK_API_TOKEN", "TOPDESK_OPERATOR_MAP"]) if (parseEnv(result)[key] !== vars[key]) throw new Error("Atualização cancelada para preservar a configuração Topdesk.");
if (readFileSync(file, "utf8") !== source) throw new Error(".dev.vars foi alterado durante a configuração. Execute novamente.");
const temporary = new URL("../.dev.vars.tmp", import.meta.url);
writeFileSync(temporary, result, { mode: 0o600, flag: "wx" });
renameSync(temporary, file);
console.log("Acesso configurado em .dev.vars. Senha armazenada somente como hash scrypt. Reinicie o servidor.");
