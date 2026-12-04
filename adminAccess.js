'use strict';

var crypto = require('crypto');

function safeEqual(leftValue, rightValue) {
  var left = Buffer.from(String(leftValue || ''));
  var right = Buffer.from(String(rightValue || ''));

  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createAccounts(environment) {
  var env = environment || {};
  var accounts = [];

  var edpUsername = String(env.GATEWAY_ADMIN_EDP_USER || 'EDP').trim();
  var edpPassword = String(env.GATEWAY_ADMIN_EDP_PASSWORD || '');
  var labUsername = String(env.GATEWAY_ADMIN_LAB_USER || 'LAB').trim();
  var labPassword = String(env.GATEWAY_ADMIN_LAB_PASSWORD || '');

  if (edpUsername && edpPassword) {
    accounts.push({ username: edpUsername, password: edpPassword, role: 'EDP' });
  }

  if (labUsername && labPassword) {
    accounts.push({ username: labUsername, password: labPassword, role: 'LAB' });
  }

  return accounts;
}

function authenticate(username, password, accounts, adminToken, edpUsername) {
  var inputUsername = String(username || '').trim();
  var inputPassword = String(password || '');
  var configuredAccounts = Array.isArray(accounts) ? accounts : [];

  for (var i = 0; i < configuredAccounts.length; i++) {
    var account = configuredAccounts[i];
    if (safeEqual(inputUsername, account.username) && safeEqual(inputPassword, account.password)) {
      return { username: account.username, role: account.role };
    }
  }

  var tokenUsername = String(edpUsername || 'EDP').trim();
  if (adminToken && safeEqual(inputUsername, tokenUsername) && safeEqual(inputPassword, adminToken)) {
    return { username: tokenUsername, role: 'EDP', token: true };
  }

  return null;
}

function permissionsFor(role) {
  var fullAccess = String(role || '').toUpperCase() === 'EDP';
  return {
    dataGateway: true,
    pairing: true,
    history: true,
    historyDelete: true,
    diagnostics: fullAccess,
    integration: fullAccess,
    testSend: fullAccess
  };
}

function canAccess(role, permission) {
  return permissionsFor(role)[permission] === true;
}

module.exports = {
  createAccounts: createAccounts,
  authenticate: authenticate,
  permissionsFor: permissionsFor,
  canAccess: canAccess
};
