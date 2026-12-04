# Dashboard IJIN DOKTER RSUIK — Meta WhatsApp Cloud API

The original doctor-notification form, patient-control module, history table, filters and statistics are retained. The WhatsApp transport is being hardened to use the official Meta WhatsApp Business Platform Cloud API; local QR pairing is not used by Cloud API.

## Runtime

- Node.js 18.17 or newer (Node.js 20 is recommended).
- Node API port remains 9002.
- MariaDB/MySQL must be reachable using private environment configuration.
- Deploy behind HTTPS and a firewall/reverse proxy.

## Environment configuration

1. Copy .env.example to a private .env on the server. Never commit it.
2. Set WA_DB_HOST, WA_DB_PORT, WA_DB_USER, WA_DB_PASSWORD and WA_DB_NAME.
3. Set separate credentials for GATEWAY_LAB_USERNAME / GATEWAY_LAB_PASSWORD and GATEWAY_EDP_USERNAME / GATEWAY_EDP_PASSWORD. LAB receives limited permissions; EDP receives full access.
4. Set GATEWAY_ALLOWED_ORIGINS to the exact origin that serves the PHP page, such as https://gateway.example.org. Node API remains on port 9002.
5. Set TRUST_PROXY=true only when requests reach Node through a trusted HTTPS reverse proxy. Set GATEWAY_ALLOW_INSECURE_HTTP=true only for an isolated trusted LAN without TLS.
6. Do not use the old migrate-db-env.js helper. It was removed because retrieving old passwords from Git history is unsafe. Set a newly rotated database password in .env.

## Meta WhatsApp Business Platform setup

1. Create/configure the Meta app and WhatsApp Business Account.
2. Register or migrate the official business phone number in Meta Business Manager. Cloud API does not use the old QR pairing screen.
3. Configure a suitable message template in WhatsApp Manager. Wait for Meta approval and use the exact approved template name and language in .env.
4. Configure WA_CLOUD_PHONE_NUMBER_ID, WA_CLOUD_ACCESS_TOKEN, WA_CLOUD_TEMPLATE_NAME, WA_CLOUD_TEMPLATE_LANGUAGE, WA_META_APP_SECRET and a random WA_WEBHOOK_VERIFY_TOKEN.
5. Expose https://YOUR-PUBLIC-HOST/webhook/whatsapp over HTTPS and route it to Node port 9002. Subscribe to the WhatsApp messages webhook field.
6. The app verifies the Meta webhook challenge and X-Hub-Signature-256. Do not disable this validation.
7. Publish a real HTTPS privacy policy and provide a real customer support contact. Present the opt-in notice and require DAFTAR followed by SETUJU before service updates are eligible. Honor STOP immediately.

## Install and start

~~~bash
npm install
npm run check
npm start
~~~

The API does not start sending while Cloud API configuration is missing. This is deliberate fail-closed behaviour.

## Important deployment actions

- Rotate exposed database credentials and use a dedicated least-privilege account.
- Unlink/revoke exposed WhatsApp Web sessions.
- Remove old .env, QR and browser-session files from web-accessible directories.
- Git history and forks may still contain old secrets/session blobs; rotate credentials and consider a repository history purge after backing up the repository.
- Do not send diagnoses, test results, medical record numbers or patient-identifying health information over WhatsApp.
