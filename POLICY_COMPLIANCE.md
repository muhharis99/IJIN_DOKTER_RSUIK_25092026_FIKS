# Policy compliance record — IJIN DOKTER RSUIK

Checked: 4 December 2026  
Official policy date: WhatsApp Business Messaging Policy page last updated 23 September 2026  
Graph API version selected: v27.0 (Meta's latest Graph API version at review date)

| Requirement | Application control | Remaining operational action |
|---|---|---|
| Recipient has supplied number and explicitly opted in | Consent table; DAFTAR then SETUJU; opt-in audit source/version/time | Publish and present the notice before enrollment |
| Opt-out on or off WhatsApp | STOP/BERHENTI disables service opt-in; staff must enter external opt-outs | Train staff and monitor opt-out records |
| Approved templates for business-initiated conversations | Only Cloud API template sender is used | Submit and wait for approval in WhatsApp Manager |
| 24-hour free-form response window | Free-form automation is only called from inbound webhook handling | Keep support escalation details accurate |
| Customer support and published privacy policy | Cloud API activation requires a valid HTTPS privacy URL and contact string | Configure real values and maintain the Meta business profile |
| No cross-recipient disclosure | Server fetches exact pending record IDs, groups rows by normalized destination number, and sends a distinct body per number | Review message source field before production |
| Sensitive health information minimization | Sender does not select patient name, no_reg or medical record fields | Hospital privacy/legal approval of template and notice |
| Webhook integrity and idempotency | HMAC SHA-256 signature check, verified GET challenge, dedupe table, delivery-status tracking | Configure public HTTPS webhook and subscribe to messages |
| Secrets and sessions | Private .env, deny rules, ignored SQL/notes/session folders; no Web session sender | Rotate exposed credentials, unlink old linked devices, assess Git-history purge |

## Status definitions

- `1`: Meta webhook reports sent, delivered or read.
- `2`: Meta reports failure or API send failed.
- `3`: Held by consent or policy guard; eligible for re-check after opt-in is completed.
- `4`: Opted out.
- `5`: Duplicate event.
- `6`: Meta accepted the API request; waiting for a status webhook.

A message in status 6 is not represented as delivered. Do not resend until the status is checked.
