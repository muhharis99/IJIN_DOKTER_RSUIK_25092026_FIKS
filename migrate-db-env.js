'use strict';

/*
 * Run once after pulling main:
 *   node migrate-db-env.js
 *
 * Reads the original DB connection from a known legacy server.js revision.
 * Writes the value only to the local ignored .env file and never prints it.
 */
var fs = require('fs');
var path = require('path');
var childProcess = require('child_process');

var root = __dirname;
var envPath = path.join(root, '.env');
var legacyServerRef = 'e7e17575ba0972536b818fa385765f04f22efc26';
var currentEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

var existingPassword = currentEnv.match(/^\s*WA_DB_PASSWORD\s*=\s*(.*)\s*$/m);
var existingValue = existingPassword ? String(existingPassword[1]).trim() : '';
var normalizedExistingValue = existingValue;
if (
  (normalizedExistingValue.charAt(0) === '"' && normalizedExistingValue.slice(-1) === '"') ||
  (normalizedExistingValue.charAt(0) === "'" && normalizedExistingValue.slice(-1) === "'")
) {
  normalizedExistingValue = normalizedExistingValue.slice(1, -1).trim();
}
var isPlaceholder = !normalizedExistingValue ||
  /^(REPLACE_WITH|CHANGE_ME|YOUR_PASSWORD)/i.test(normalizedExistingValue);

if (existingPassword && !isPlaceholder) {
  console.log('WA_DB_PASSWORD sudah terisi pada .env; tidak ada perubahan.');
  process.exit(0);
}

var previousSource;
try {
  previousSource = childProcess.execFileSync('git', [
    'show',
    legacyServerRef + ':server.js'
  ], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  });
} catch (error) {
  console.error('Tidak dapat membaca konfigurasi database versi lama dari Git.');
  console.error('Isi WA_DB_PASSWORD secara manual di file .env.');
  process.exit(1);
}

var poolBlock = previousSource.match(/mysql\.createPool\s*\(\s*\{[\s\S]*?\}\s*\)/);
var passwordMatch = poolBlock && poolBlock[0].match(
  /password\s*:\s*(?:process\.env\.[A-Za-z0-9_]+\s*\|\|\s*)?(['"])([\s\S]*?)\1/
);
if (!passwordMatch || !passwordMatch[2]) {
  console.error('Password database lama tidak ditemukan. Isi WA_DB_PASSWORD secara manual di .env.');
  process.exit(1);
}

var newLine = 'WA_DB_PASSWORD=' + JSON.stringify(passwordMatch[2]);
var nextContent;
if (existingPassword) {
  nextContent = currentEnv.replace(/^\s*WA_DB_PASSWORD\s*=.*$/m, newLine);
} else {
  nextContent = currentEnv.trim()
    ? currentEnv.replace(/\s*$/, '\n') + newLine + '\n'
    : newLine + '\n';
}

fs.writeFileSync(envPath, nextContent, { encoding: 'utf8', mode: 0o600 });
try { fs.chmodSync(envPath, 0o600); } catch (_) {}

console.log('WA_DB_PASSWORD berhasil dipindahkan ke .env lokal (tidak ditampilkan).');
console.log('File .env diabaikan Git; jangan commit file tersebut.');
