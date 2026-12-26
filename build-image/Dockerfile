# What build.yml needs to build systemd-build. Docker caches this between builds, so a change here,
# such as a new Blood version, is what installs it all again.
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
