'use strict';

/*
 * Run once on the deployment server after pulling this update:
 *   node migrate-db-env.js
 *
 * It reads the password from the previous committed server.js (HEAD^), writes
 * it into a private .env file, and never prints the password to the terminal.
 * This allows server.js to stop carrying the database password in source code.
 */
var fs = require('fs');
var path = require('path');
var childProcess = require('child_process');

var root = __dirname;
var envPath = path.join(root, '.env');
var currentEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

if (/^\s*WA_DB_PASSWORD\s*=/m.test(currentEnv)) {
  console.log('WA_DB_PASSWORD sudah tersedia di .env; tidak ada perubahan.');
  process.exit(0);
}

var previousSource;
try {
  previousSource = childProcess.execFileSync('git', ['show', 'HEAD^:server.js'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  });
} catch (error) {
  console.error('Tidak dapat membaca server.js versi sebelumnya dari Git. Atur WA_DB_PASSWORD secara manual pada .env.');
  process.exit(1);
}

var poolBlock = previousSource.match(/mysql\.createPool\s*\(\s*\{[\s\S]*?\}\s*\)/);
var passwordMatch = poolBlock && poolBlock[0].match(/password\s*:\s*(['"])([\s\S]*?)\1/);
if (!passwordMatch) {
  console.error('Password database tidak ditemukan pada server.js versi sebelumnya. Atur WA_DB_PASSWORD secara manual.');
  process.exit(1);
}

var newLine = 'WA_DB_PASSWORD=' + JSON.stringify(passwordMatch[2]);
var nextContent = currentEnv.trim()
  ? currentEnv.replace(/\s*$/, '\n') + newLine + '\n'
  : newLine + '\n';

fs.writeFileSync(envPath, nextContent, { encoding: 'utf8', mode: 0o600 });
try { fs.chmodSync(envPath, 0o600); } catch (_) {}

console.log('WA_DB_PASSWORD berhasil dipindahkan ke .env dengan permission 600.');
console.log('Tambahkan akun GATEWAY_ADMIN_LAB_PASSWORD dan GATEWAY_ADMIN_EDP_PASSWORD ke .env sebelum membuka dashboard.');
