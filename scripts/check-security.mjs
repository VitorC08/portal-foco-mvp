import { readFileSync } from "node:fs";
import { requiredVersions, atLeast } from "./security-policy.mjs";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url)));
const errors = [];
for (const [name, minimum] of Object.entries(requiredVersions)) {
  const expected = manifest.dependencies?.[name] ?? manifest.devDependencies?.[name];
  const resolved = lock.packages?.[`node_modules/${name}`]?.version;
  if (!atLeast(expected, minimum)) errors.push(`${name}: versão declarada precisa ser >= ${minimum}`);
  if (resolved !== expected) errors.push(`${name}: lockfile não corresponde à versão declarada`);
  try {
    const installed = JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url))).version;
    if (installed !== expected) errors.push(`${name}: instalação precisa ser atualizada`);
  } catch { errors.push(`${name}: pacote não instalado`); }
}
for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
  if (path.endsWith("/sharp") && !atLeast(pkg.version, "0.35.5")) errors.push(`${path}: sharp vulnerável no lockfile`);
  for (const name of ["react-server-dom-webpack", "react-server-dom-turbopack", "react-server-dom-parcel"]) {
    if (path.endsWith("/" + name) && (!atLeast(pkg.version, "19.2.9") || pkg.version === "19.3.0")) errors.push(`${path}: RSC vulnerável no lockfile`);
  }
}
if (errors.length) {
  console.error("Inicialização/build bloqueados por dependências pendentes:\n" + errors.map(e => "- " + e).join("\n"));
  console.error("Com acesso ao registro npm, execute: npm run security:update");
  process.exitCode = 1;
} else console.log("Versões de segurança e lockfile conferidos. Execute também npm audit para novos avisos.");
