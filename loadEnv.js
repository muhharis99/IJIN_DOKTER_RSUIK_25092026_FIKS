'use strict';

var fs = require('fs');
var path = require('path');

function decodeValue(rawValue) {
  var value = String(rawValue || '').trim();
  if (!value) return '';

  if (value[0] === '"' && value[value.length - 1] === '"') {
    try { return JSON.parse(value); } catch (_) { return value.slice(1, -1); }
  }
  if (value[0] === "'" && value[value.length - 1] === "'") {
    return value.slice(1, -1).replace(/\\'/g, "'");
  }

  var commentIndex = value.search(/\s+#/);
  if (commentIndex >= 0) value = value.slice(0, commentIndex).trim();
  return value;
}

module.exports = function loadEnv(filePath) {
  var targetPath = filePath || path.join(__dirname, '.env');
  if (!fs.existsSync(targetPath)) return false;

  var lines = fs.readFileSync(targetPath, 'utf8').split(/\r?\n/);
  lines.forEach(function (line) {
    var text = String(line || '').trim();
    if (!text || text.charAt(0) === '#') return;

    var match = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) return;

    var key = match[1];
    if (Object.prototype.hasOwnProperty.call(process.env, key)) return;
    process.env[key] = decodeValue(match[2]);
  });

  return true;
};
