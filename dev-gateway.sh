#!/usr/bin/env bash

set -euo pipefail
shopt -s inherit_errexit

SCRIPT_DIR="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

source "${SCRIPT_DIR}/scripts/libs/common.sh"

# Constants/Variables
readonly COMPOSE_FILE_PATH="${SCRIPT_DIR}/stacks/gateway/dev/compose.yaml"
readonly ENV_FILE_PATH="${SCRIPT_DIR}/profiles/development/.env"

# Run
main() {
    exec docker compose --env-file "${ENV_FILE_PATH}" -f "${COMPOSE_FILE_PATH}" "$@"
}

main "$@"
