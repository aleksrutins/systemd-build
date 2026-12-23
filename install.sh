#!/bin/sh
# Installs systemd-build from this directory. Run as root, after building it.
set -eu
cd "$(dirname "$0")"
install -Dm755 systemd-build /usr/local/bin/systemd-build
install -Dm644 -t /etc/systemd/system systemd/*.service systemd/*.socket
install -Dm644 -t /usr/local/share/systemd-build assets/*
install -Dm644 systemd/systemd-build.sysusers /etc/sysusers.d/systemd-build.conf
install -Dm644 systemd/systemd-build.rules /etc/polkit-1/rules.d/50-systemd-build.rules
[ -e /etc/systemd-build.yml ] || install -m644 systemd-build.yml /etc/systemd-build.yml
systemd-sysusers systemd-build.conf
install -d /var/lib/systemd-build
install -d -m2770 -g systemd-build-users /var/lib/systemd-build/artifacts
systemctl daemon-reload
echo "Installed. Set \`repos\` in /etc/systemd-build.yml."
