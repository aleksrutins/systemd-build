# Makes the disk of a virtual machine out of the image IMAGE. Docker caches it like any other build.
ARG IMAGE

FROM ubuntu:24.04 AS tools
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends busybox-static e2fsprogs \
        linux-image-virtual qemu-utils \
    && rm -rf /var/lib/apt/lists/*

FROM ${IMAGE} AS vm
USER 0:0
# A disk has no place for the image's ENV.
RUN export -p >/.systemd-build-env

FROM tools AS disk
COPY --from=vm / /vm
COPY docker-disk /build/
COPY guest /build/guest
RUN sh /build/docker-disk /vm /out

FROM scratch
COPY --from=disk /out/ /
