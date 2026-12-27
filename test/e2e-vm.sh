#!/bin/bash
# Runs e2e.sh in a virtual machine that is thrown away afterwards, with the systemd-build in this
# directory's parent. For the image in build-image, which has the machine. Needs /dev/kvm.
set -euo pipefail
cd "$(dirname "$0")/.."
vm=/opt/e2e-vm

if ! [ -c /dev/kvm ]; then
    echo 'no /dev/kvm here: add "--device=/dev/kvm" to docker_run_args in /etc/systemd-build.yml' >&2
    exit 1
fi
case $(uname -m) in
    x86_64) qemu=(qemu-system-x86_64 -machine q35); console=ttyS0 ;;
    aarch64) qemu=(qemu-system-aarch64 -machine virt,gic-version=host); console=ttyAMA0 ;;
    *) echo "no virtual machine for $(uname -m)" >&2; exit 1 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -cf "$tmp/in.tar" systemd-build install.sh systemd-build.yml README.md systemd assets vm test/e2e.sh
truncate -s 4096 "$tmp/result"
cpus=$(nproc)

# The machine's own disk comes first, so it is vda; changes to it go to a temporary file.
# The time is passed on because on arm64 the machine doesn't read its hardware clock. The test's output comes through hvc0.
status=0
timeout --foreground 3300 "${qemu[@]}" -accel kvm -cpu host -smp $((cpus < 4 ? cpus : 4)) -m 5120 \
    -nodefaults -no-reboot -display none -netdev user,id=net -device virtio-net-pci,netdev=net,romfile= \
    -kernel "$vm/vmlinuz" -append "root=/dev/vda rw console=$console quiet systemd.getty_auto=no panic=-1 systemd.clock_usec=$(date +%s)000000" \
    -drive "file=$vm/disk.qcow2,if=none,id=root,snapshot=on" -device virtio-blk-pci,drive=root \
    -drive "file=$tmp/in.tar,format=raw,if=none,id=in,readonly=on" -device virtio-blk-pci,drive=in,serial=in \
    -drive "file=$tmp/result,format=raw,if=none,id=result" -device virtio-blk-pci,drive=result,serial=result \
    -serial "file:$tmp/console" -device virtio-serial-pci -chardev stdio,id=out,signal=off -device virtconsole,chardev=out \
    </dev/null || status=$?

result=$(tr -d '\0\n' <"$tmp/result")
if [ -z "$result" ]; then
    tail -n 60 "$tmp/console" >&2
    echo "the virtual machine ended without a result (QEMU: $status)" >&2
    exit 1
fi
exit "$result"
