#!/usr/bin/env bash

set -euo pipefail
shopt -s inherit_errexit

SCRIPT_DIR="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

source "${SCRIPT_DIR}/scripts/libs/common.sh"
source "${SCRIPT_DIR}/scripts/libs/dependencies.sh"

# Run
main() {
    # The repos' dependency scripts read their .env.development.local.
    node "${SCRIPT_DIR}/scripts/profile.mjs" render
    run_dependency_scripts "${SCRIPT_DIR}" 'install-dependencies.sh'
}

main "$@"
