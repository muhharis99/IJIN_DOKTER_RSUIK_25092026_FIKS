# WhatsApp Policy & Production Security Baseline

**Reviewed:** 4 December 2026  
**Transport:** Meta WhatsApp Business Platform Cloud API only  
**Graph API version:** v27.0

## Mandatory messaging rules
1. A number in the hospital database is not WhatsApp consent. The recipient must explicitly opt in to receive WhatsApp notifications from **RSU Islam Klaten**, with the purpose clearly explained.
2. The recipient opts in by sending `DAFTAR` to the business WhatsApp number. `STOP` immediately disables this service-notification consent. The signed Meta webhook processes both keywords.
3. Outbound business-initiated messages are sent only as a pre-approved Meta template. Configure a suitable **UTILITY** template in WhatsApp Manager before enabling sending.
4. The configured template must contain exactly one BODY placeholder `{{1}}`. Suggested template for submission:

   `RSU Islam Klaten: terdapat perubahan jadwal praktik dokter berikut: {{1}}. Untuk berhenti menerima notifikasi ini, balas STOP.`

5. Free-form confirmations for `DAFTAR` and `STOP` are replies to a fresh inbound user message, within the 24-hour customer-service window.
6. Legacy WhatsApp Web/QR automation is not used for outbound messages. Cloud API numbers are managed in Meta Business Manager, not paired with a local QR.

## Cloud API setup
Set these values only in the private server-side `.env`: `WA_CLOUD_PHONE_NUMBER_ID`, `WA_CLOUD_ACCESS_TOKEN`, `WA_CLOUD_TEMPLATE_NAME`, `WA_CLOUD_TEMPLATE_LANGUAGE=id`, `WA_META_APP_SECRET`, and `WA_WEBHOOK_VERIFY_TOKEN`.

Meta webhook callback URL: `https://YOUR-HOST/webhook/whatsapp`. Subscribe to the WhatsApp `messages` webhook field. The gateway verifies GET subscription challenges and POST `X-Hub-Signature-256` signatures.

## Consent enrollment
- Tell the recipient the business identity, WhatsApp channel, and purpose: service notifications about doctor-practice schedule changes.
- Obtain an affirmative opt-in before the first message. This implementation uses the `DAFTAR` inbound keyword.
- Keep auditable consent evidence if the opt-in is collected through another channel.
- Honor STOP and opt-out requests submitted outside WhatsApp by updating the consent record as well.

## Hospital data and privacy
Do not include diagnoses, test results, medical record numbers, identity numbers, or other health information in WhatsApp message parameters. Keep messages to minimum-necessary service information. Indonesia's Personal Data Protection Law classifies health information as specific personal data; the hospital must determine the legal basis, notice, retention, security and processor arrangements before production use.

## Secret and repository handling
- Keep `.env` outside Git and apply restrictive file permissions (for example, `chmod 600 .env`).
- Use a dedicated least-privilege database account, not a shared administrator/root user.
- Rotate any database password ever committed to the public repository.
- Revoke/unlink WhatsApp browser sessions exposed in Git history. Removing files in a new commit does not erase old Git objects, forks or caches.
- Keep Node port 9002 behind a firewall/reverse proxy and use HTTPS. Set `GATEWAY_ALLOW_INSECURE_HTTP=true` only for a trusted isolated LAN without TLS.
- Do not commit `tokens/`, `.wwebjs_auth/`, `node_modules/`, QR images, logs or `.env`.

## Activation status
Outbound sends fail closed until Cloud API credentials, an approved template and explicit recipient consent are configured. There is no fallback to unofficial WhatsApp Web automation.
