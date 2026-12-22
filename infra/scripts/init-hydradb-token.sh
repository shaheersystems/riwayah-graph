#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)

TOKEN_PATH="${1:-${HYDRADB_AUTH_TOKEN_FILE:-$REPO_ROOT/.hydradb/auth-token}}"
case "$TOKEN_PATH" in
  /*) ;;
  *) TOKEN_PATH="$REPO_ROOT/$TOKEN_PATH" ;;
esac

TOKEN_DIR=$(dirname -- "$TOKEN_PATH")
mkdir -p "$TOKEN_DIR"

if [ -d "$TOKEN_PATH" ]; then
  if [ -z "$(ls -A "$TOKEN_PATH")" ]; then
    rmdir "$TOKEN_PATH"
  else
    printf 'Error: %s is a non-empty directory. Remove it before initializing the HydraDB auth token.\n' "$TOKEN_PATH" >&2
    exit 1
  fi
fi

if [ -f "$TOKEN_PATH" ] && [ -s "$TOKEN_PATH" ]; then
  if tr -d ' \t\r\n' < "$TOKEN_PATH" | grep -q .; then
    chmod 0644 "$TOKEN_PATH"
    printf 'HydraDB auth token already exists at %s; keeping existing token.\n' "$TOKEN_PATH"
    exit 0
  fi
fi

generate_token() {
  if [ -n "${HYDRADB_AUTH_TOKEN:-}" ]; then
    printf '%s' "$HYDRADB_AUTH_TOKEN"
    return 0
  fi

  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32 | tr -d '\r\n'
    return 0
  fi

  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import secrets; print(secrets.token_hex(32), end="")'
    return 0
  fi

  od -An -tx1 -N32 /dev/urandom | tr -d ' \t\r\n'
}

TOKEN_VALUE=$(generate_token)
if [ -z "$TOKEN_VALUE" ]; then
  printf 'Error: Failed to generate a non-empty HydraDB auth token.\n' >&2
  exit 1
fi

TMP_FILE="$TOKEN_DIR/.auth-token.tmp.$$"
cleanup() {
  rm -f "$TMP_FILE"
}
trap cleanup EXIT INT TERM

umask 022
printf '%s' "$TOKEN_VALUE" > "$TMP_FILE"
chmod 0644 "$TMP_FILE"
mv -f "$TMP_FILE" "$TOKEN_PATH"
trap - EXIT INT TERM

printf 'Initialized HydraDB local dev auth token at %s\n' "$TOKEN_PATH"
