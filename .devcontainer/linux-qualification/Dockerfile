# SPDX-License-Identifier: AGPL-3.0-only
# Ubuntu 26.04 x64. Keep the tool versions aligned with the producer policy.
FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    acl build-essential ca-certificates cmake curl git libatomic1 openssh-client procps xz-utils \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Keep only verified runtime trees in this layer. Install project dependencies
# in the disposable checkout after its identity has been confirmed.
RUN set -eu; \
    curl -fsSL --retry 3 https://nodejs.org/dist/v26.13.1/node-v26.13.1-linux-x64.tar.xz -o /tmp/node.tar.xz; \
    echo "5c063e46bab0fbc1c17cc445d7ff129cbdcd0471be6ed83b6ab864f8143bc864  /tmp/node.tar.xz" | sha256sum -c -; \
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1; \
    curl -fsSL --retry 3 https://github.com/astral-sh/python-build-standalone/releases/download/20261201/cpython-3.15.2%2B20261201-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz -o /tmp/python.tar.gz; \
    echo "45b4e4173efa8ffffa57af181517e4d62fed031c26e6dcff7962b356a0e34e21  /tmp/python.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/python.tar.gz -C /usr/local --strip-components=1; \
    npm install --global --ignore-scripts --no-audit --no-fund --cache=/tmp/npm-cache npm@12.2.2; \
    rm -f /tmp/node.tar.xz /tmp/python.tar.gz; \
    rm -rf /tmp/npm-cache; \
    node --version && npm --version && python3 --version

USER ubuntu
