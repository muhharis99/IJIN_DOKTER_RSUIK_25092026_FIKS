# WhatsApp Policy & Production Security Baseline

Policy checked: 4 December 2026  
WhatsApp Business Messaging Policy page last updated: 23 September 2026  
Transport: Meta WhatsApp Business Platform Cloud API  
Graph API: v27.0 (latest version listed by Meta at the check date)

## Required business controls

1. The hospital may contact a WhatsApp recipient only when it has the person's number and explicit opt-in permission for subsequent messages from RSU Islam Klaten. A phone number in SIMRS is not evidence of WhatsApp opt-in.
2. This implementation requires a two-step WhatsApp enrollment. The recipient sends `DAFTAR` after viewing the published notice, then the gateway describes the exact category—non-promotional service notices about doctor-practice schedule changes—and asks for `SETUJU`. Only a current pending `DAFTAR` plus `SETUJU` enables messages.
3. Honor STOP/BERHENTI and opt-out requests made on or off WhatsApp. Off-channel opt-outs must be recorded by authorized staff before another send.
4. Outbound business-initiated conversations use a Meta-approved Message Template. Template name, language, category and approved use must match WhatsApp Manager. This application's suggested category is UTILITY, but Meta determines final categorization and approval.
5. Free-form automated replies such as DAFTAR/STOP confirmations are responses to user messages and must stay within the 24-hour customer-service window. Provide a clear human support route.
6. Keep an accurate WhatsApp Business profile with customer support contact information and a valid email, website or telephone contact. Publish a real HTTPS privacy policy before activation.
7. Never put patient names, medical record numbers, diagnoses, treatments, test results or other sensitive health details into a WhatsApp template parameter. The application fetches practice-change details by exact record IDs and groups them only by their matching destination number; it never broadcasts one aggregate list of recipients' details to every number.
8. Do not use WhatsApp for telemedicine or send/request health information where applicable regulation prohibits distribution to systems that do not meet heightened requirements. The hospital privacy/legal team must approve the precise message content, lawful basis, notices, retention, access and processor arrangements.
9. Monitor blocks, reports, opt-outs, delivery failures and template quality. Stop messaging where recipient feedback shows the messages are unwanted.

## Enrollment dialogue

- Recipient sends `DAFTAR`.
- Gateway explains the business identity, notification scope, privacy link and support contact, then asks for `SETUJU`.
- Recipient sends `SETUJU` within the configured pending-consent period.
- Recipient sends `STOP` at any time to revoke consent. Authorized staff must also honor opt-outs submitted outside WhatsApp.

The consent audit records event type, source, timestamp and notice version. Message bodies are not written into the consent table.

## Suggested template for Meta review

This is a draft only; approval is not guaranteed:

`RSU Islam Klaten: terdapat pembaruan jadwal praktik dokter: {{1}}. Untuk bantuan, hubungi kanal resmi RSU Islam Klaten. Untuk berhenti menerima notifikasi ini, balas STOP.`

The gateway sends one BODY text parameter to the configured approved template. Do not assume a template is approved or Utility until WhatsApp Manager confirms it.

## 24-hour service window and support

The webhook validates GET verification challenges and POST `X-Hub-Signature-256` using the Meta App Secret. Inbound messages are deduplicated by message ID. Status events are idempotently associated with the corresponding Cloud API message ID. Messages with unknown send-log IDs are retried by responding with an HTTP error so the event is not silently discarded.

## Required private environment

Set in the server-side `.env` file only:

- Database: `WA_DB_HOST`, `WA_DB_PORT`, `WA_DB_USER`, `WA_DB_PASSWORD`, `WA_DB_NAME`, optional `WA_DB_RME_NAME`.
- Admin: `GATEWAY_LAB_USERNAME/PASSWORD`, `GATEWAY_EDP_USERNAME/PASSWORD`.
- Network: exact `GATEWAY_ALLOWED_ORIGINS`, HTTPS reverse proxy, `TRUST_PROXY`, firewall.
- Meta: `WA_CLOUD_PHONE_NUMBER_ID`, `WA_CLOUD_ACCESS_TOKEN`, `WA_CLOUD_TEMPLATE_NAME`, `WA_CLOUD_TEMPLATE_LANGUAGE`, `WA_META_APP_SECRET`, `WA_WEBHOOK_VERIFY_TOKEN`.
- Notice/support: real HTTPS `WA_PRIVACY_POLICY_URL`, real `WA_SUPPORT_CONTACT_TEXT`, optional `WA_SUPPORT_EMAIL`.

Webhook callback: `https://YOUR-PUBLIC-HOST/webhook/whatsapp`. Subscribe to the WhatsApp `messages` webhook field.

## Secret and data handling

- Keep `.env` outside Git, chmod 600, and make sure Apache denies it.
- Use a dedicated least-privilege database user, not a shared administrator.
- Rotate all database passwords previously present in Git history.
- Unlink/revoke WhatsApp Web sessions whose profiles were committed. Removing files in a new commit does not remove prior Git blobs, forks or caches.
- Do not commit SQL dumps, terminal screenshots, `note/`, `trash/`, `tokens/`, `.wwebjs_auth/`, `node_modules/`, logs or secrets.
- Node remains on port **9002**, bound behind a trusted HTTPS reverse proxy/firewall. No automatic fallback to WhatsApp Web, Venom or QR pairing is present.

## Activation gate

Outbound messaging is deliberately disabled until official Meta Cloud API credentials, webhook verification, an approved template, a real public privacy URL, a real support contact and explicit recipient opt-in are available. This is a fail-closed state, not a production-ready connection.
