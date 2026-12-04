'use strict';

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
  permissionsFor: permissionsFor,
  canAccess: canAccess
};
