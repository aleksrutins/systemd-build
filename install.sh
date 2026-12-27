#!/bin/sh
# Installs systemd-build from this directory: a release archive, or a checkout after building it.
# Run as root. The program and its assets go under $PREFIX, by default /usr/local.
set -eu
cd "$(dirname "$0")"

prefix=${PREFIX:-/usr/local}
while [ "$prefix" != "${prefix%/}" ]; do prefix=${prefix%/}; done
# The prefix is written into the units, where other characters can have a special meaning.
case $prefix in
    *[!A-Za-z0-9/._+-]* | */../* | */.. | */./* | */. | *//*) echo "error: PREFIX can't be used in a unit: $PREFIX" >&2; exit 1 ;;
    /home | /home/* | /root | /root/* | /run/user | /run/user/* | /tmp | /tmp/* | /var/tmp | /var/tmp/*)
        echo "error: the units can't see files in $prefix; choose another PREFIX" >&2; exit 1 ;;
    /*) ;;
    *) echo "error: PREFIX must be an absolute path other than /" >&2; exit 1 ;;
esac
[ -x systemd-build ] || { echo "error: no systemd-build here; build it first" >&2; exit 1; }

install -Dm755 systemd-build "$prefix/bin/systemd-build"
install -Dm644 -t "$prefix/share/systemd-build" assets/*
for file in Dockerfile docker-disk; do install -Dm644 -t "$prefix/share/systemd-build/vm" "vm/$file"; done
for file in host-disk kernel; do install -Dm755 -t "$prefix/share/systemd-build/vm" "vm/$file"; done
install -Dm644 -t "$prefix/share/systemd-build/vm/guest" vm/guest/*
install -d /etc/systemd/system
for unit in systemd/*.service systemd/*.socket; do
    sed "s|/usr/local/|$prefix/|g" "$unit" | install -m644 /dev/stdin "/etc/systemd/system/${unit##*/}"
done
install -Dm644 systemd/systemd-build.sysusers /etc/sysusers.d/systemd-build.conf
install -Dm644 systemd/systemd-build.rules /etc/polkit-1/rules.d/50-systemd-build.rules
[ -e /etc/systemd-build.yml ] || install -m644 systemd-build.yml /etc/systemd-build.yml
systemd-sysusers systemd-build.conf
install -d /var/lib/systemd-build
install -d -m2770 -g systemd-build-users /var/lib/systemd-build/artifacts
systemctl daemon-reload
echo "Installed in $prefix. Set \`repos\` in /etc/systemd-build.yml."
