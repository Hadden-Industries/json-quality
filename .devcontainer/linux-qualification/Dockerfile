# SPDX-License-Identifier: AGPL-3.0-only
# Ubuntu 26.04 x64. Keep the tool versions aligned with the producer policy.
FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    acl build-essential ca-certificates cmake curl git libatomic1 openssh-client procps xz-utils \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Keep only verified runtime trees in this layer. Install project dependencies
# in the disposable checkout after its identity has been confirmed.
RUN set -eu; \
    curl -fsSL --retry 3 https://nodejs.org/dist/v26.15.0/node-v26.15.0-linux-x64.tar.xz -o /tmp/node.tar.xz; \
    echo "8cca2e7a67e8e7d21ba7929638b18c5ad1c77a3229c1105b687dd1522b7c3fc6  /tmp/node.tar.xz" | sha256sum -c -; \
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1; \
    curl -fsSL --retry 3 https://github.com/astral-sh/python-build-standalone/releases/download/20261211/cpython-3.15.3%2B20261211-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz -o /tmp/python.tar.gz; \
    echo "9df18f1211e53504f276e17c4f5a4d833ab1a7d18dc33ca61d26cdfeb8d1ded1  /tmp/python.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/python.tar.gz -C /usr/local --strip-components=1; \
    npm install --global --ignore-scripts --no-audit --no-fund --cache=/tmp/npm-cache npm@12.2.3; \
    rm -f /tmp/node.tar.xz /tmp/python.tar.gz; \
    rm -rf /tmp/npm-cache; \
    node --version && npm --version && python3 --version

USER ubuntu
