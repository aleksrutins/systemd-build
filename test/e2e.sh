#!/bin/bash
# End-to-end test: installs systemd-build, pushes to real repositories as `git`, and reads the
# journal. It creates users and changes system files, so only run it as root on a throwaway machine.
set -euo pipefail
[ "${E2E_THROWAWAY_MACHINE:-}" = 1 ] || { echo "set E2E_THROWAWAY_MACHINE=1 on a disposable machine" >&2; exit 2; }
cd "$(dirname "$0")/.."

root=/srv/git
failures=0
trap 'kill "$(cat $root/daemon.pid 2>/dev/null)" 2>/dev/null || true' EXIT

as_git() { runuser -u git -- env -C "$root" HOME="$root" "$@"; }

# repo NAME: creates a bare repository with the hook, and a clone at $root/work/NAME.
repo() {
    as_git git init -q --bare "$root/$1.git"
    printf '#!/bin/sh\nexec systemd-build post-receive\n' | as_git tee "$root/$1.git/hooks/post-receive" >/dev/null
    chmod +x "$root/$1.git/hooks/post-receive"
    as_git git clone -q "$root/$1.git" "$root/work/$1" 2>/dev/null
}

# put NAME PATH: writes stdin to a file in the clone.
put() { as_git mkdir -p "$(dirname "$root/work/$1/$2")"; as_git tee "$root/work/$1/$2" >/dev/null; }

# push NAME [REFSPEC...]
push() {
    local dir=$root/work/$1; shift
    as_git git -C "$dir" add -A
    as_git git -C "$dir" commit -qm test
    as_git git -C "$dir" push -q origin "${@:-main}"
}

# expect finished|failed TEMPLATE SPEC: waits for that build and keeps its log in $log.
expect() {
    local unit result=""
    unit=$(systemd-escape --template="$2@.service" "$3")
    for _ in $(seq 120); do
        log=$(journalctl --no-pager -o cat -u "$unit")
        case $log in
            *"Finished $unit"*) result=finished; break ;;
            *"Failed to start $unit"*) result=failed; break ;;
        esac
        sleep 1
    done
    if [ "$result" = "$1" ]; then echo "ok   $2 $3 $1"; else bad "$2 $3: wanted $1, got ${result:-timeout}"; fi
}

bad() { echo "FAIL $1"; printf '%s\n' "$log" | sed 's/^/     | /'; failures=$((failures + 1)); }
# Whole-line matches, so an echoed command never counts as its own output.
has() { if grep -qxF -- "$1" <<<"$log"; then echo "ok     has: $1"; else bad "missing: $1"; fi; }
lacks() { if grep -qxF -- "$1" <<<"$log"; then bad "unexpected: $1"; else echo "ok     lacks: $1"; fi; }

# Setup

id git >/dev/null 2>&1 || useradd --system --home-dir "$root" --shell /bin/bash git
install -d -o git -g git "$root" "$root/work"
git config --system --add safe.directory '*'
as_git git config --global init.defaultBranch main
as_git git config --global user.name e2e
as_git git config --global user.email e2e@example.com
./install.sh
echo "repos: $root" >/etc/systemd-build.yml
systemctl try-restart polkit
as_git git daemon --base-path="$root" --export-all --reuseaddr --detach --pid-file="$root/daemon.pid"
address=$(hostname -I | cut -d' ' -f1)
log=""

# A job with no image

repo dep; echo from-dep | put dep file; push dep
repo host-app
put host-app build.yml <<Y
sources: [$root/host-app.git, $root/dep.git]
steps:
  - name: user
    commands: ['id -gn', 'cat dep/file']
  - name: dir
    dir: host-app
    commands: ['basename "\$PWD"']
  - name: only-main
    branch: main
    commands: ['echo ran-\$(echo main)']
  - name: only-other
    branch: other
    commands: ['echo ran-\$(echo other)']
  - name: sandbox
    commands: ['touch /etc/e2e || echo read-only', 'docker ps >/dev/null 2>&1 || echo no-docker']
Y
push host-app main main:other
expect finished build host-app:main
has systemd-build-users; has from-dep; has host-app; has ran-main; lacks ran-other; has read-only; has no-docker
expect finished build host-app:other
has ran-other; lacks ran-main

# A failing step stops the job and fails the unit

repo broken
put broken build.yml <<'Y'
steps:
  - name: a
    commands: ['echo before', 'exit 3', 'echo after']
Y
push broken
expect failed build broken:main
has before; lacks after; has "error: sh exited with status 3"

# Pushes during a build: the newest commit is built next

repo moving
put moving build.yml <<'Y'
steps:
  - name: a
    commands: ['cat moving/version', 'sleep 5']
Y
echo v1 | put moving version; push moving
for _ in $(seq 60); do journalctl --no-pager -o cat SYSTEMD_BUILD=moving:main | grep -qx v1 && break; sleep 0.5; done
echo v2 | put moving version; push moving
echo v3 | put moving version; push moving
expect finished build moving:main
has v1; lacks v2; has v3

# Each form of image

repo named
put named build.yml <<'Y'
image: node:alpine
steps:
  - name: a
    commands: ['node -p "6*7"', 'echo kept > /marker']
  - name: b
    dir: named
    commands: ['cat /marker', 'pwd']
Y
push named
repo local-image
put local-image ci/Dockerfile <<'Y'
FROM node:alpine
RUN echo built-from-directory > /which
Y
put local-image build.yml <<'Y'
image: {build: ./ci}
steps: [{name: a, commands: [cat /which]}]
Y
push local-image
repo image-source
put image-source sub/Dockerfile <<'Y'
FROM node:alpine
RUN echo built-from-git > /which
Y
push image-source
repo git-image
put git-image build.yml <<Y
image: {build: "git://$address/image-source.git:/sub"}
steps: [{name: a, commands: [cat /which]}]
Y
push git-image

expect finished build-docker named:main
has 42; has kept; has /workspace/named
expect finished build-docker local-image:main
has built-from-directory
expect finished build-docker git-image:main
has built-from-git

# Nothing left behind, and the hook user can't touch other units

log=$(docker ps --all --filter label=systemd-build)
if [ -z "$(docker ps --all --quiet --filter label=systemd-build)" ]; then echo "ok   no containers left"; else bad "containers left"; fi
log=$(ls /var/tmp)
if compgen -G '/var/tmp/build.*' >/dev/null; then bad "workspaces left"; else echo "ok   no workspaces left"; fi
log=""
if as_git systemctl --no-ask-password restart systemd-journald 2>/dev/null; then bad "git restarted another unit"; else echo "ok   git can't manage other units"; fi

if [ "$failures" -gt 0 ]; then echo "$failures failed"; exit 1; fi
echo "all passed"
