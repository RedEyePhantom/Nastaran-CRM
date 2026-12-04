#!/usr/bin/env bash
set -euo pipefail

# Bootstrap Let's Encrypt TLS certificate for Nginx reverse proxy.
# Requires DOMAIN_NAME and CERTBOT_EMAIL exported or present in .env.

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${DOMAIN_NAME:?DOMAIN_NAME must be set (e.g. crm.example.ir)}"
: "${CERTBOT_EMAIL:?CERTBOT_EMAIL must be set for ACME registration}"

WEBROOT_DIR="./deploy/nginx/certbot-www"
mkdir -p "${WEBROOT_DIR}/.well-known/acme-challenge"

echo "Requesting Let's Encrypt certificate for ${DOMAIN_NAME}..."
docker run --rm \
  -v "$(pwd)/deploy/nginx/certbot-www:/var/www/certbot" \
  -v "nastaran_letsencrypt_certs:/etc/letsencrypt" \
  certbot/certbot:latest certonly \
    --webroot \
    --webroot-path=/var/www/certbot \
    --email "${CERTBOT_EMAIL}" \
    --agree-tos \
    --no-eff-email \
    -d "${DOMAIN_NAME}"

echo "Reloading Nginx with issued certificate..."
docker compose exec nginx nginx -s reload
echo "TLS certificate bootstrap completed."
