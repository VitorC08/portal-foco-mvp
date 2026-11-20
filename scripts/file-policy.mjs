import { basename } from "node:path";

export function sensitiveStagedFile(file, content, secrets = []) {
  const name = basename(file);
  const example = name === ".dev.vars.example" || name === ".env.example";
  const sensitive = (!example && /^(?:\.env|\.?dev\.vars|\.portal-credentials)/.test(name)) || /\.(?:pem|key|p12|pfx|crt|cer|der|log|bak)$/i.test(name) || /(?:^|\/)(?:node_modules|\.wrangler|dist|\.next|\.vinext|\.agents|\.codex)\//.test(file);
  const credential = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}|(?:ghp_|github_pat_)[a-zA-Z0-9_]{20,}|AKIA[A-Z0-9]{16}/.test(content) || secrets.some(secret => content.includes(secret));
  return sensitive || credential;
}
