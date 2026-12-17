#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

remote=ibarheem@fydp.pucit.edu.pk
ssh_args=(-F /dev/null -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes)
fail() { printf '%s\n' "$*" >&2; exit 1; }

case "${1:-}" in
    -h|--help)
        printf '%s\n' 'Usage: ./scripts/deploy-production.sh [--initialize]'
        exit 0 ;;
    ''|--initialize) ;;
    *) fail 'Pass --initialize only for a first production install.' ;;
esac
[[ $# -le 1 ]] || fail 'Too many arguments.'
[[ $(git branch --show-current) == master ]] || fail 'Check out the reviewed master branch.'
[[ -z $(git status --porcelain) ]] || fail 'Deploy from a clean checkout.'
revision=$(git rev-parse HEAD)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
suffix=$(python3 -c 'import secrets; print(secrets.token_hex(4))')
release="${revision:0:12}-$stamp-$suffix"
bundle=$(mktemp)
trap 'rm -f -- "$bundle"' EXIT
git -c tar.umask=0022 archive --format=tar.gz "$revision" > "$bundle"
checksum=$(sha256sum "$bundle")
checksum=${checksum%% *}

receive=$(cat <<'REMOTE'
set -Eeuo pipefail
umask 077
release=$1
checksum=$2
mode=$3
export PUCON_PRODUCTION_ROOT="$HOME/Documents/pucon-27"
releases="$PUCON_PRODUCTION_ROOT/releases"
mkdir -p "$releases"
incoming=$(mktemp -d "$releases/.incoming-XXXXXXXX")
trap 'rm -rf -- "$incoming"' EXIT
cat > "$incoming/release.tar.gz"
printf '%s  %s\n' "$checksum" "$incoming/release.tar.gz" | sha256sum -c --status
mkdir "$incoming/source"
# Docker copies these modes into images that run under unprivileged users.
tar -xzf "$incoming/release.tar.gz" -C "$incoming/source" --no-same-owner --same-permissions
printf 'PUCON_API_IMAGE=pucon-api:%s\nPUCON_FRONTEND_IMAGE=pucon-web:%s\nPUCON_ADMIN_IMAGE=pucon-admin:%s\n' \
    "$release" "$release" "$release" > "$incoming/source/runtime.env"
mv -T --no-clobber "$incoming/source" "$releases/$release"
bash "$releases/$release/scripts/production-db.sh" apply-release "$release" "$mode"
REMOTE
)
printf -v command 'bash -c %q bash %q %q %q' "$receive" "$release" "$checksum" "${1:-}"
ssh "${ssh_args[@]}" -T "$remote" "$command" < "$bundle"
