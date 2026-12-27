# What build.yml needs to build and test systemd-build. Docker caches this between builds, so a change
# here, such as a new Blood version, is what installs it all again.

# The virtual machine that test/e2e-vm.sh runs the end-to-end test in: a kernel, and a disk with
# everything the test expects of a machine. With QEMU in it, the test also runs virtual machines there,
# emulated if this one has no KVM.
FROM ubuntu:24.04 AS vm
RUN case $(dpkg --print-architecture) in amd64) qemu=qemu-system-x86 ;; *) qemu=qemu-system-arm ;; esac \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl dbus docker-buildx \
        docker.io git hostname iproute2 iptables linux-image-virtual polkitd procps "$qemu" systemd systemd-sysv udev \
    && rm -rf /var/lib/apt/lists/*
COPY vm/ /
RUN chmod 755 /usr/local/sbin/e2e && systemctl enable e2e.service systemd-networkd.service docker.service

FROM ubuntu:24.04 AS disk
RUN apt-get update && apt-get install -y --no-install-recommends e2fsprogs qemu-utils
COPY --from=vm / /vm
# Docker manages these two while it builds, so they can't be written in the stage before.
RUN echo 'nameserver 10.0.2.3' > /vm/etc/resolv.conf \
    && printf '127.0.0.1 localhost e2e\n' > /vm/etc/hosts && echo e2e > /vm/etc/hostname \
    && cp -L /vm/boot/vmlinuz /vmlinuz \
    && mke2fs -q -t ext4 -d /vm /disk.raw 24G \
    && qemu-img convert -O qcow2 /disk.raw /disk.qcow2 && rm -rf /disk.raw /vm

FROM ubuntu:24.04

# The -cross packages are the C libraries of the architecture this machine doesn't have, and lld links
# for both.
RUN case $(dpkg --print-architecture) in amd64) other=arm64 ;; *) other=amd64 ;; esac \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates clang curl git \
        lld "libc6-dev-$other-cross" "libgcc-13-dev-$other-cross" \
    && rm -rf /var/lib/apt/lists/*

ARG BLOOD_VERSION=0.0.23
RUN curl -fsSL --retry 3 -o /tmp/install-blood.sh "https://raw.githubusercontent.com/anomalyco/blood/v$BLOOD_VERSION/tools/install/install.sh" \
    && sh /tmp/install-blood.sh --version "$BLOOD_VERSION" \
    && rm /tmp/install-blood.sh
ENV PATH="/root/.blood/bin:$PATH"

RUN case $(dpkg --print-architecture) in amd64) qemu=qemu-system-x86 ;; *) qemu=qemu-system-arm ;; esac \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$qemu" \
    && rm -rf /var/lib/apt/lists/*
COPY --from=disk /vmlinuz /disk.qcow2 /opt/e2e-vm/
