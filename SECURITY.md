# Security Policy

## Supported deployment

The supported deployment is the current main branch with the official Meta WhatsApp Business Platform Cloud API transport, HTTPS, protected admin endpoints and private environment configuration.

## Reporting a vulnerability

Do not publish credentials, access tokens, patient data, webhook signatures or session artifacts in an issue. Report security concerns privately to the repository maintainers and include a minimal reproduction without sensitive data.

## Operational security

- Rotate credentials if they were ever committed.
- Keep the Node service on port 9002 behind a firewall and HTTPS reverse proxy.
- Restrict CORS to the exact dashboard origin.
- Protect admin access with unique LAB/EDP credentials.
- Revoke browser sessions whose token/profile data was exposed.
