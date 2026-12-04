'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeNumber } = require('../sendMessage');
const access = require('../adminAccess');
const cloud = require('../whatsappCloudApi');
const { requireAdminAuth } = require('../adminSecurity');

test('Indonesian phone numbers are normalized without changing international numbers', () => {
  assert.equal(normalizeNumber('0856 0056 3340'), '6285600563340');
  assert.equal(normalizeNumber('+62 856-0056-3340'), '6285600563340');
  assert.equal(normalizeNumber('85600563340'), '6285600563340');
  assert.equal(normalizeNumber(''), null);
});

test('LAB is limited and EDP receives full dashboard permissions', () => {
  const lab = access.permissionsFor('LAB');
  const edp = access.permissionsFor('EDP');

  assert.equal(lab.dataGateway, true);
  assert.equal(lab.pairing, true);
  assert.equal(lab.history, true);
  assert.equal(lab.diagnostics, false);
  assert.equal(lab.integration, false);
  assert.equal(lab.testSend, false);

  assert.equal(edp.diagnostics, true);
  assert.equal(edp.integration, true);
  assert.equal(edp.testSend, true);
});

test('Graph API version validator accepts v27.0 and rejects malformed versions', () => {
  assert.equal(cloud.validGraphVersion('v27.0'), true);
  assert.equal(cloud.validGraphVersion('v26.0'), true);
  assert.equal(cloud.validGraphVersion('27.0'), false);
  assert.equal(cloud.validGraphVersion('v27'), false);
  assert.equal(cloud.validGraphVersion('v27.x'), false);
});

test('Cloud API configuration fails closed when production values are missing', () => {
  const keys = [
    'WA_CLOUD_API_VERSION', 'WA_CLOUD_PHONE_NUMBER_ID', 'WA_CLOUD_ACCESS_TOKEN',
    'WA_CLOUD_TEMPLATE_NAME', 'WA_CLOUD_TEMPLATE_LANGUAGE', 'WA_META_APP_SECRET',
    'WA_WEBHOOK_VERIFY_TOKEN', 'WA_PRIVACY_POLICY_URL', 'WA_SUPPORT_CONTACT_TEXT'
  ];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    assert.equal(cloud.isConfigured(), false);

    process.env.WA_CLOUD_API_VERSION = 'v27.0';
    process.env.WA_CLOUD_PHONE_NUMBER_ID = '123456789';
    process.env.WA_CLOUD_ACCESS_TOKEN = 'test-token';
    process.env.WA_CLOUD_TEMPLATE_NAME = 'approved_utility_template';
    process.env.WA_CLOUD_TEMPLATE_LANGUAGE = 'id';
    process.env.WA_META_APP_SECRET = 'app-secret';
    process.env.WA_WEBHOOK_VERIFY_TOKEN = 'verify-token';
    process.env.WA_PRIVACY_POLICY_URL = 'https://hospital.example.id/privacy';
    process.env.WA_SUPPORT_CONTACT_TEXT = '+62 272 123456';
    assert.equal(cloud.isConfigured(), true);

    process.env.WA_PRIVACY_POLICY_URL = 'https://CHANGE_TO_PRIVACY_URL';
    assert.equal(cloud.isConfigured(), false);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('Admin middleware rejects missing credentials and attaches the configured LAB role', () => {
  const keys = ['GATEWAY_ADMIN_ENABLED', 'GATEWAY_LAB_USERNAME', 'GATEWAY_LAB_PASSWORD',
    'GATEWAY_EDP_USERNAME', 'GATEWAY_EDP_PASSWORD', 'GATEWAY_ALLOW_INSECURE_HTTP'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const makeResponse = () => ({
    code: 200,
    headers: {},
    body: null,
    status(value) { this.code = value; return this; },
    set(key, value) { this.headers[key] = value; return this; },
    json(value) { this.body = value; return this; }
  });

  try {
    process.env.GATEWAY_ADMIN_ENABLED = 'true';
    process.env.GATEWAY_LAB_USERNAME = 'LAB_TEST';
    process.env.GATEWAY_LAB_PASSWORD = 'test-lab-password';
    process.env.GATEWAY_EDP_USERNAME = 'EDP_TEST';
    process.env.GATEWAY_EDP_PASSWORD = 'test-edp-password';
    process.env.GATEWAY_ALLOW_INSECURE_HTTP = 'false';

    const req = {
      ip: '198.51.100.45',
      secure: true,
      headers: {
        authorization: 'Basic ' + Buffer.from('LAB_TEST:test-lab-password').toString('base64')
      },
      socket: { remoteAddress: '198.51.100.45' }
    };
    const res = makeResponse();
    let continued = false;
    requireAdminAuth(req, res, () => { continued = true; });
    assert.equal(continued, true);
    assert.deepEqual(req.admin, { username: 'LAB_TEST', role: 'LAB' });

    const denied = makeResponse();
    requireAdminAuth({
      ip: '198.51.100.46',
      secure: true,
      headers: {},
      socket: { remoteAddress: '198.51.100.46' }
    }, denied, () => assert.fail('Unauthorized request must not continue.'));
    assert.equal(denied.code, 401);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
