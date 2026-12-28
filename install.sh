#!/usr/bin/env bash
set -euo pipefail

die() { printf 'install: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'HELP'
Usage: install.sh [install|update|repair|uninstall] [options]
  install                    Install the latest release (default)
  update                     Install a newer release
  repair                     Download the installed version again and put its files and links back
  uninstall                  Remove this install; projects keep their .flows/
  --version VERSION          Use this release instead of the latest
  --prefix DIR               Installation prefix (default: ~/.local)
  --force                    Reinstall, or allow a downgrade on update
  --dry-run                  Print the version and the paths, and change nothing
  --help                     Show this help
HELP
}

release_url() {
  case "$1" in
    https://*) return 0 ;;
    http://*)
      [[ ${1#http://} =~ ^(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?(/|$) ]]
      ;;
    *) return 1 ;;
  esac
}

download() {
  local url="$1" output="$2" protocol status
  local network_args=()
  local redirects=0
  while [[ "$redirects" -le 10 ]]; do
    release_url "$url" || die "HTTPS is required outside loopback: $url"
    protocol='=https'
    network_args=()
    case "$url" in
      http://*) protocol='=http'; network_args=(--noproxy '*') ;;
    esac
    status=$(curl -q "${network_args[@]+"${network_args[@]}"}" --silent --show-error --proto "$protocol" --max-time 300 \
      -o "$output" -w '%{http_code} %{redirect_url}' -- "$url") ||
      die "cannot download the release from $url"
    case "$status" in
      200\ *) return ;;
      301\ *|302\ *|303\ *|307\ *|308\ *)
        url=${status#* }
        redirects=$((redirects + 1))
        ;;
      *)
        die "release unavailable (HTTP ${status%% *})"
        ;;
    esac
  done
  die "too many release redirects"
}

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum < "$1"
  else
    shasum -a 256 < "$1"
  fi
}

verify_file() {
  local digest
  [[ "$2" =~ ^[[:xdigit:]]{64}$ ]] || die "invalid checksum for $1"
  [[ -f "$1" && ! -L "$1" ]] || die "missing regular file: $1"
  digest=$(checksum "$1")
  [[ "${digest%% *}" == "$2" ]] || die "checksum mismatch for $1"
}

valid_version() {
  [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]]
}

older_than() {
  LC_ALL=C awk -v next_version="$1" -v current_version="$2" '
    BEGIN {
      sub(/\+.*/, "", next_version)
      sub(/\+.*/, "", current_version)
      split(next_version, a, "-")
      split(current_version, b, "-")
      split(a[1], x, ".")
      split(b[1], y, ".")
      for (i = 1; i <= 3; i++)
        if (x[i]+0 != y[i]+0) exit !(x[i]+0 < y[i]+0)
      a_pre = substr(next_version, length(a[1])+2)
      b_pre = substr(current_version, length(b[1])+2)
      if (a_pre == "" || b_pre == "") exit !(a_pre != "" && b_pre == "")
      na = split(a_pre, x, ".")
      nb = split(b_pre, y, ".")
      for (i = 1; i <= na && i <= nb; i++) {
        if ("." x[i] == "." y[i]) continue
        xn = x[i] ~ /^[0-9]+$/
        yn = y[i] ~ /^[0-9]+$/
        if (xn && yn) exit !(x[i]+0 < y[i]+0)
        if (xn != yn) exit !xn
        exit !("." x[i] < "." y[i])
      }
      exit !(na < nb)
    }'
}

require_node() {
  command -v node >/dev/null 2>&1 || die "Node >= 22.18 is required"
  local v
  v=$(node -p 'process.versions.node')
  LC_ALL=C awk -v v="$v" 'BEGIN {
    n = split(v, a, ".")
    if (n < 2) exit 1
    major = a[1] + 0
    minor = a[2] + 0
    if (major > 22 || (major == 22 && minor >= 18)) exit 0
    exit 1
  }' || die "Node >= 22.18 is required (found $v)"
}

installed_version() {
  local link="$prefix/share/openflow/current"
  local target
  [[ -L "$link" ]] || return 1
  target=$(readlink "$link")
  valid_version "$target" || return 1
  printf '%s\n' "$target"
}

# The command may be a link of ours, or one that `npm install -g --prefix` made from a checkout.
ours_bin() {
  local link="$prefix/bin/openflow" target
  [[ -e "$link" || -L "$link" ]] || return 1
  [[ -L "$link" ]] || die "$link was not installed by this script"
  target=$(readlink "$link")
  case "$target" in
    ../share/openflow/*) return 0 ;;
    ../lib/node_modules/openflow/bin/openflow) from_npm=1 ;;
    *) die "$link was not installed by this script" ;;
  esac
}

swap_link() {
  local dir="$1" name="$2" target="$3"
  local tmp="$dir/.$name.new.$$" old="$dir/.$name.old.$$"
  ln -s "$target" "$tmp"
  if [[ -L "$dir/$name" || -e "$dir/$name" ]]; then
    mv -f "$dir/$name" "$old"
    mv -f "$tmp" "$dir/$name"
    rm -f "$old"
  else
    mv -f "$tmp" "$dir/$name"
  fi
}

check_archive() {
  local archive="$1" root="$2" entry
  tar -tzf "$archive" > "$temp/entries" || die "cannot read archive"
  while IFS= read -r entry; do
    case "$entry" in
      *'/../'*|*'/..'|*'//'*|*$'\r'*) die "unsafe archive path: $entry" ;;
      "$root"|"$root/"*) ;;
      *) die "unexpected archive path: $entry" ;;
    esac
  done < "$temp/entries"
  tar -tvzf "$archive" > "$temp/types"
  if LC_ALL=C awk 'substr($0, 1, 1) != "-" && substr($0, 1, 1) != "d" { bad = 1 } END { exit !bad }' "$temp/types"; then
    die "archive contains links or special files"
  fi
}

fetch_release() {
  local base="${OPENFLOW_RELEASE_BASE:-https://github.com/Herklos/OpenFlow}"
  local directory digest name entry count=0 archive="" archive_digest=""
  base=${base%/}
  release_url "$base" || die "HTTPS is required outside loopback: $base"
  directory="$base/releases/latest/download"
  if [[ -n "$requested_version" ]]; then
    directory="$base/releases/download/openflow-v$requested_version"
  fi
  download "$directory/SHA256SUMS" "$temp/SHA256SUMS"
  while read -r digest name; do
    [[ -n "${digest:-}" ]] || continue
    name=${name#\*}
    case "$name" in
      openflow-*.tar.gz)
        entry=${name#openflow-}
        entry=${entry%.tar.gz}
        valid_version "$entry" || continue
        [[ -z "$requested_version" || "$entry" == "$requested_version" ]] || continue
        version=$entry
        archive=$name
        archive_digest=$digest
        count=$((count + 1))
        ;;
    esac
  done < "$temp/SHA256SUMS"
  [[ "$count" -eq 1 ]] || die "expected one openflow archive in SHA256SUMS"
  download "$directory/$archive" "$temp/$archive"
  verify_file "$temp/$archive" "$archive_digest"
  check_archive "$temp/$archive" "openflow-$version"
  tar -xzf "$temp/$archive" -C "$temp"
  local file
  for file in bin/openflow dist/flow-cli.js dist/flow-plugin.js dist/flow-app.json; do
    [[ -f "$temp/openflow-$version/$file" ]] || die "archive is missing $file"
  done
}

clear_quarantine() {
  local tree="$1"
  if [[ "$(uname -s)" == Darwin ]] && command -v xattr >/dev/null 2>&1; then
    xattr -dr com.apple.quarantine "$tree" 2>/dev/null || true
  fi
}

note_path() {
  local bin="$prefix/bin" found
  case ":$PATH:" in
    *":$bin:"*)
      hash -r
      found=$(command -v openflow 2>/dev/null || true)
      [[ -z "$found" || "$found" -ef "$bin/openflow" ]] ||
        printf 'Another openflow comes first on PATH: %s\n' "$found" >&2
      ;;
    *)
      case "${SHELL:-}" in
        */fish) printf 'Add %s to PATH: fish_add_path "%s"\n' "$bin" "$bin" >&2 ;;
        *) printf 'Add %s to PATH, in the profile of your shell: export PATH="%s:$PATH"\n' "$bin" "$bin" >&2 ;;
      esac
      ;;
  esac
}

note_node_manager() {
  local node_path manager
  node_path=$(command -v node 2>/dev/null || true)
  case "$node_path" in
    */.nvm/*) manager=nvm ;;
    */.fnm/*) manager=fnm ;;
    */.volta/*) manager=volta ;;
    */.asdf/*) manager=asdf ;;
    *) return 0 ;;
  esac
  printf 'node comes from %s (%s): programs started without your shell profile will not find it. Fix: ln -s %s ~/.local/bin/node, or add %s to PATH for those programs.\n' \
    "$manager" "$node_path" "$(node -p 'process.execPath')" "$(dirname "$node_path")" >&2
}

place_restore() {
  if [[ -n "${dest:-}" && ! -e "$dest" && ! -L "$dest" && -n "${prev:-}" && -e "$prev" ]]; then
    mv "$prev" "$dest" || true
  fi
  [[ -z "${incoming:-}" ]] || rm -rf "$incoming"
}

place_release() {
  local share="$prefix/share/openflow" src="$temp/openflow-$version" old
  dest="$share/$version"
  prev=""
  incoming=""
  clear_quarantine "$src"
  mkdir -p "$share" "$prefix/bin"
  incoming="$share/.incoming.$$"
  mv "$src" "$incoming"
  if [[ -e "$dest" || -L "$dest" ]]; then
    prev="$share/.prev.$$"
    mv "$dest" "$prev"
  fi
  if ! mv "$incoming" "$dest"; then
    [[ -z "$prev" ]] || mv "$prev" "$dest"
    die "cannot place the release"
  fi
  swap_link "$share" current "$version"
  swap_link "$prefix/bin" openflow "../share/openflow/current/bin/openflow"
  if [[ -n "$prev" ]]; then rm -rf "$prev"; fi
  prev=""
  incoming=""
  # The version replaced stays until the next update: a host that still runs reads its files.
  if [[ -n "$current" && "$current" != "$version" ]]; then
    for old in "$share"/[0-9]*; do
      case "${old##*/}" in
        "$current"|"$version") ;;
        *) rm -rf "$old" ;;
      esac
    done
  fi
}

install_or_update() {
  local current="" from_npm=0
  require_node
  current=$(installed_version || true)
  case "$command" in
    update) [[ -n "$current" ]] || die "not installed; run install first (or repair, if files are missing)" ;;
    repair)
      [[ -d "$prefix/share/openflow" ]] || die "not installed; run install first"
      # Without a readable version, the latest one.
      requested_version=${requested_version:-$current}
      force=1
      ;;
  esac
  if [[ -e "$prefix/bin/openflow" || -L "$prefix/bin/openflow" ]]; then
    ours_bin
  fi
  fetch_release
  if [[ -n "$current" && "$force" -eq 0 ]]; then
    if [[ "$version" == "$current" ]]; then
      if [[ "$command" == update ]]; then
        printf 'Already up to date: %s\n' "$version"
      else
        printf 'Already installed: %s\n' "$version"
      fi
      return
    fi
    if [[ "$command" == update ]] && older_than "$version" "$current"; then
      die "downgrade from $current to $version requires --force"
    fi
  fi
  if [[ "$dry_run" -eq 1 ]]; then
    printf 'dry run: %s openflow %s\n' "$command" "$version"
    printf 'dry run: %s\n' "$prefix/share/openflow/$version" "$prefix/share/openflow/current" "$prefix/bin/openflow"
    return
  fi
  place_release
  if [[ "$from_npm" -eq 1 ]]; then
    printf 'The openflow command came from npm and a checkout. It now runs the release; the checkout is untouched.\n'
  fi
  if [[ "$command" == update && "$current" != "$version" ]]; then
    printf 'Updated openflow %s -> %s\n' "$current" "$version"
    printf 'Next: restart a running "openflow up" or service, and run "openflow init" in each project.\n'
  elif [[ "$command" == repair ]]; then
    printf 'Repaired openflow %s in %s\n' "$version" "$prefix"
    printf 'To repair a project, run "openflow init" in it: it puts missing files back and keeps the ones you edited.\n'
  else
    printf 'Installed openflow %s to %s\n' "$version" "$prefix"
  fi
  note_path
  note_node_manager
}

uninstall() {
  local share="$prefix/share/openflow" link="$prefix/bin/openflow"
  local ver="" remove_link=0
  if [[ -L "$share/current" ]]; then ver=$(readlink "$share/current"); fi
  if [[ -L "$link" ]]; then
    case "$(readlink "$link")" in
      ../share/openflow/*) remove_link=1 ;;
    esac
  fi
  if [[ "$remove_link" -eq 0 && ! -e "$share" && ! -L "$share" ]]; then
    printf 'openflow is not installed under %s\n' "$prefix"
    return
  fi
  if [[ "$dry_run" -eq 1 ]]; then
    if [[ "$remove_link" -eq 1 ]]; then printf 'dry run: %s\n' "$link"; fi
    if [[ -e "$share" || -L "$share" ]]; then printf 'dry run: %s\n' "$share"; fi
    return
  fi
  if [[ "$remove_link" -eq 1 ]]; then rm -f "$link"; fi
  if [[ -e "$share" || -L "$share" ]]; then rm -rf "$share"; fi
  printf 'Removed openflow %s from %s\n' "${ver:-unknown}" "$prefix"
}

main() {
  local command=install command_set=0 requested_version="" prefix=""
  local force=0 dry_run=0 version="" dest="" prev="" incoming="" part=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      install|update|repair|uninstall)
        [[ "$command_set" -eq 0 ]] || die "specify one command"
        command=$1
        command_set=1
        ;;
      --version|--prefix)
        [[ $# -ge 2 && -n "$2" && "$2" != --* ]] || die "$1 needs a value"
        case "$1" in
          --version) requested_version=${2#v}; valid_version "$requested_version" || die "invalid version" ;;
          --prefix) prefix=$2 ;;
        esac
        shift
        ;;
      --force) force=1 ;;
      --dry-run) dry_run=1 ;;
      --help|-h) usage; return ;;
      *) die "unknown argument: $1" ;;
    esac
    shift
  done
  prefix=${prefix:-${HOME:-}/.local}
  case "$prefix" in
    '~') prefix=$HOME ;;
    '~/'*) prefix="$HOME/${prefix:2}" ;;
    /*) ;;
    *) prefix="$PWD/${prefix#./}" ;;
  esac
  prefix=${prefix%/}
  [[ "$prefix" == /* && "$prefix" != / && "$prefix" != *$'\n'* ]] || die "unsafe prefix"
  part=${prefix#/}
  while [[ -n "$part" ]]; do
    [[ -n "${part%%/*}" && "${part%%/*}" != . && "${part%%/*}" != .. ]] || die "unsafe prefix"
    [[ "$part" == */* ]] || break
    part=${part#*/}
  done
  if [[ -d "$prefix" ]]; then
    [[ "$(cd "$prefix" && pwd -P)" != / ]] || die "unsafe prefix"
  fi
  if [[ "$command" == uninstall ]]; then
    uninstall
    return
  fi
  temp=$(mktemp -d "${TMPDIR:-/tmp}/openflow-install.XXXXXX")
  trap 'place_restore; rm -rf "${temp:-}"' EXIT
  install_or_update
}

main "$@"
