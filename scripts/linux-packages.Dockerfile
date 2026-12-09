# Builds the Linux packages (AppImage, deb, rpm) the way the release workflow does, on the oldest
# supported base (Ubuntu 22.04, glibc 2.35). Used by scripts/linux-packages.sh.
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl build-essential pkg-config file git xz-utils \
      libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev patchelf \
      libgstreamer1.0-dev libgstreamer-plugins-base1.0-dev \
      gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav \
      gstreamer1.0-pulseaudio gstreamer1.0-tools \
      rpm squashfs-tools desktop-file-utils \
  && rm -rf /var/lib/apt/lists/*
# Node 22 (official tarball) and pnpm through corepack-free npm install of the pinned version.
ARG NODE_VERSION=22.23.4
RUN arch=$(dpkg --print-architecture | sed 's/amd64/x64/') \
  && curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$arch.tar.xz" \
     | tar -xJ -C /usr/local --strip-components=1
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:$PATH
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.1
