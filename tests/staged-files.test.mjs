import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sensitiveStagedFile } from '../scripts/file-policy.mjs';
import { atLeast } from '../scripts/security-policy.mjs';

test('política do commit aceita modelo vazio e bloqueia nomes sensíveis em qualquer pasta', () => {
  assert.equal(sensitiveStagedFile('.dev.vars.example', 'TOPDESK_API_TOKEN=""'), false);
  for (const path of ['dev.vars', '.dev.vars', 'public/dev.vars', 'public/.env', 'backup.key', '.wrangler/state/file', 'dist/server/index.js']) {
    assert.equal(sensitiveStagedFile(path, ''), true, path);
  }
});
test('política encontra segredo conhecido em arquivo renomeado ou modelo', () => {
  const dummy = 'test-secret-not-a-real-credential';
  assert.equal(sensitiveStagedFile('config.txt', 'copiado:' + dummy, [dummy]), true);
  assert.equal(sensitiveStagedFile('.dev.vars.example', dummy, [dummy]), true);
});
test('política rejeita hash de senha e chave privada fora de arquivos de ambiente', () => {
  const dummyHash = 'scrypt$' + 'a'.repeat(32) + '$' + 'b'.repeat(64);
  assert.equal(sensitiveStagedFile('app/config.ts', dummyHash), true);
  assert.equal(sensitiveStagedFile('backup.txt', '-----BEGIN ' + 'PRIVATE KEY-----'), true);
});
test('versões antigas e pré-lançamentos não passam pelo piso de segurança', () => {
  assert.equal(atLeast('19.2.6', '19.2.9'), false);
  assert.equal(atLeast('1.0.0-beta.5', '1.2.0'), false);
  assert.equal(atLeast('19.2.9', '19.2.9'), true);
});
