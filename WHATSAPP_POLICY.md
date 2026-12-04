# WhatsApp Policy & Production Security Baseline

Policy review date: 4 December 2026  
WhatsApp Business Messaging Policy update: 23 September 2026  
Transport: Meta WhatsApp Business Platform Cloud API  
Default Graph API version: v27.0

## Mandatory messaging controls

1. Contact a person on WhatsApp only when the hospital has the person's number and explicit permission to receive subsequent WhatsApp messages from RSU Islam Klaten. A number in SIMRS alone is not consent.
2. Consent must state the business identity and purpose. This implementation requires the user to send DAFTAR to the official business number before service notifications are eligible.
3. Honor STOP/BERHENTI and opt-outs received on WhatsApp or through other hospital channels. Other-channel opt-outs must be written to the consent record by authorized staff.
4. Business-initiated conversations on WhatsApp Business Platform use an approved message template. Free-form replies are allowed only inside the 24-hour customer-service window that opens or resets when the user messages the business.
5. Automation during the 24-hour window must have a clear route to a human agent or another support channel. Publish a working telephone number, email, web support or in-chat human escalation path.
6. Do not use WhatsApp for telemedicine or send/request health-related information where applicable law prohibits distribution to systems without heightened safeguards.
7. Do not send diagnoses, treatment details, test results, medical record numbers, identity numbers or other sensitive health information through this gateway. Keep schedule notices generic and minimum-necessary. Have the hospital privacy/legal team review the notice, consent, lawful basis, privacy policy and retention design before production.
8. Template category and approval are controlled by Meta. Do not assume a template is Utility merely because the application labels it so; submit the exact wording for Meta review and use it only for its approved purpose.
9. Monitor quality rating, blocks, opt-outs, delivery errors and template pauses. Stop or adjust messaging when recipient feedback indicates the messages are unwanted.

## Suggested business-initiated template

Suggested template for submission to WhatsApp Manager (approval is not guaranteed):

"RSU Islam Klaten: terdapat pembaruan jadwal praktik dokter: {{1}}. Untuk bantuan, hubungi kanal resmi RSU Islam Klaten. Untuk berhenti menerima notifikasi ini, balas STOP."

The integration sends one text parameter to the approved template BODY placeholder. The actual template name and language must exactly match the approved Meta template.

## Cloud API environment

Set these values only in the private server-side .env:
- WA_CLOUD_PHONE_NUMBER_ID
- WA_CLOUD_ACCESS_TOKEN
- WA_CLOUD_TEMPLATE_NAME
- WA_CLOUD_TEMPLATE_LANGUAGE=id
- WA_META_APP_SECRET
- WA_WEBHOOK_VERIFY_TOKEN
- WA_CLOUD_API_VERSION=v27.0

Webhook callback URL:

https://YOUR-PUBLIC-HOST/webhook/whatsapp

Route the public HTTPS endpoint to the Node service on port 9002, subscribe to the WhatsApp messages webhook field, and keep signature verification enabled.

## Secrets and repository

- Keep .env out of Git; use file permissions such as chmod 600 .env.
- Use a dedicated least-privilege database account instead of shared administrator credentials.
- Rotate every database credential ever committed to the public repository.
- Revoke/unlink any WhatsApp Web browser sessions whose profiles were committed. Removing files in the latest commit does not erase old Git objects, forks or caches.
- Keep port 9002 behind a firewall and HTTPS reverse proxy; set GATEWAY_ALLOWED_ORIGINS to the exact PHP dashboard origin.
- LAB and EDP credentials must be distinct and configured in the private .env.
- Do not commit .env, tokens/, .wwebjs_auth/, node_modules/, QR images or logs.

## Activation state

Sending intentionally fails closed until official Meta Cloud API credentials, a live signed webhook, an approved template and recipient opt-in records are configured. There is no fallback to WhatsApp Web, Venom or other unofficial session automation.
