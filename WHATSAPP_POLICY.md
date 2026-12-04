# WhatsApp Policy & Production Security Baseline

Last checked: 4 December 2026.

## Official channel and current API version
The system uses Meta's official WhatsApp Business Platform Cloud API. The configured Graph API version is **v27.0**, which Meta currently lists as the latest Graph API version. Keep it configurable and review Meta's changelog before upgrades.

## Required consent and opt-out
A hospital patient phone number is not WhatsApp consent. The recipient must be informed that they will receive WhatsApp messages from RSU Islam Klaten and the category/purpose of those messages. This implementation uses a two-step enrollment:
1. Recipient sends `DAFTAR` after seeing the hospital's opt-in notice.
2. The gateway explains the specific category—service notifications about doctor-practice schedule changes, not promotions—and asks the recipient to reply `SETUJU`.
3. Only `SETUJU` inside the pending-consent period enables service messages.
4. `STOP` immediately records opt-out. Staff must also honor requests received through other channels.

Record evidence of the notice version, date/time, source and scope. Keep the published privacy policy and a real support/escalation contact in the Meta Business profile and configured environment. A generic phone-number list is not sufficient evidence of opt-in.

## Templates and 24-hour customer-service window
Business-initiated conversations on the WhatsApp Business Platform must use an approved message template. Within 24 hours of the user's last message, the business may respond without a template. Free-form automated replies must offer a clear, direct route to human support. The configured template should be approved as **UTILITY** when its actual content and purpose meet Meta's Utility category requirements; Meta can review/reclassify/reject templates.

Template example for submission (not yet approved):
`RSU Islam Klaten: terdapat perubahan jadwal praktik dokter berikut: {{1}}. Untuk berhenti menerima notifikasi layanan ini, balas STOP. Bantuan petugas: [kontak resmi].`

The configured template name and language must exactly match the approved entry in WhatsApp Manager. The gateway fails closed until a template and required credentials are configured.

## Personal data and hospital information
The sending service composes each recipient's message from only rows assigned to that recipient's phone number. It does not broadcast one combined message containing other recipients' details. Do not send diagnoses, test results, medical record numbers, identity numbers, treatment details or other health information over WhatsApp. Restrict messages to minimum-necessary operational notices and obtain the hospital's privacy/legal approval for the exact message content and processing arrangement. Meta's policy places responsibility on the business for required notices, permissions, consent, privacy disclosures and applicable law.

## Webhook handling
Meta webhook GET subscription challenges are checked against `WA_WEBHOOK_VERIFY_TOKEN`. POST notifications are checked with HMAC SHA-256 against `WA_META_APP_SECRET` and the `X-Hub-Signature-256` header. Inbound message IDs are deduplicated before processing. Delivery status webhooks are stored against the Cloud API message ID.

## Configuration checklist
Set these values in the private server-side `.env`:
- DB: `WA_DB_HOST`, `WA_DB_USER`, `WA_DB_PASSWORD`, `WA_DB_NAME`, optionally `WA_DB_RME_NAME`.
- Admin: `GATEWAY_LAB_USERNAME/PASSWORD` and `GATEWAY_EDP_USERNAME/PASSWORD`.
- Browser/API: exact `GATEWAY_ALLOWED_ORIGINS`, `TRUST_PROXY`, HTTPS and firewall rules.
- Meta: `WA_CLOUD_PHONE_NUMBER_ID`, `WA_CLOUD_ACCESS_TOKEN`, `WA_CLOUD_TEMPLATE_NAME`, `WA_CLOUD_TEMPLATE_LANGUAGE`, `WA_META_APP_SECRET`, `WA_WEBHOOK_VERIFY_TOKEN`.
- Notice/support: `WA_PRIVACY_POLICY_URL`, `WA_SUPPORT_CONTACT_TEXT`.

Webhook callback:
`https://YOUR-HOST/webhook/whatsapp`

Subscribe to the WhatsApp `messages` webhook field. Keep webhook endpoint reachable via HTTPS.

## Secret handling
Keep `.env` outside Git; apply `chmod 600 .env`. Use a dedicated least-privilege database account. Rotate the DB password previously present in this public repository. Revoke/unlink WhatsApp Web browser sessions that were ever committed; removing current files does not remove Git history, forks or caches. Keep `tokens/`, `.wwebjs_auth/`, `node_modules/`, QR images and logs out of Git. The Node API remains on port **9002** and should be reachable only through the trusted reverse proxy/firewall.

## Activation status
Outbound sends remain disabled until the Meta Cloud API, approved template, privacy URL, support contact and explicit recipient opt-in are configured. No automatic fallback to WhatsApp Web, Venom or another unofficial session transport exists.
