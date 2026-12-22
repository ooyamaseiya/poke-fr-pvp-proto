# syntax=docker/dockerfile:1
# 隔離ネットワーク (battle_isolated) 内でデバッグを行うための opencode コンテナ。
# node:22-bookworm は gcc / g++ / make / python3 / curl / git 等を土台に含むため、
# Node.js・Python・better-sqlite3 系の検証をそのまま行える。
FROM node:22-bookworm

ARG OPENCODE_VERSION=latest
ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TERM=xterm-256color

RUN apt-get update \
    && echo "wireshark-common wireshark-common/install-setuid boolean false" | debconf-set-selections \
    && apt-get install -y --no-install-recommends \
      # --- 基本ユーティリティ / シェル / ソース解析 ---
      bash-completion \
      ca-certificates \
      curl \
      wget \
      git \
      openssh-client \
      gnupg \
      locales \
      tzdata \
      jq \
      ripgrep \
      fd-find \
      bat \
      tree \
      less \
      file \
      zip \
      unzip \
      xz-utils \
      patch \
      diffutils \
      vim \
      nano \
      tmux \
      screen \
      # --- プロセス / ファイル / システムコール調査 ---
      procps \
      psmisc \
      lsof \
      strace \
      htop \
      # --- ネットワーク / DNS / 経路 / ポート疎通 ---
      iproute2 \
      net-tools \
      iputils-ping \
      iputils-tracepath \
      traceroute \
      mtr-tiny \
      dnsutils \
      whois \
      netcat-openbsd \
      socat \
      nmap \
      tcpdump \
      tshark \
      ngrep \
      ethtool \
      inetutils-telnet \
      # --- HTTP / TLS / プロキシ / ブラウザレス確認 ---
      openssl \
      httpie \
      proxychains4 \
      w3m \
      # --- DB / 画像 (ocr_server/debug_last) 確認 ---
      sqlite3 \
      libsqlite3-dev \
      imagemagick \
      chafa \
      # --- Python デバッグ用ライブラリ（隔離環境で pip を使わない前提） ---
      python3 \
      python3-pip \
      python3-venv \
      python3-requests \
      python3-httpx \
      python3-websockets \
      python3-yaml \
      python3-pil \
      python3-dotenv \
    && ln -sf /usr/bin/fdfind /usr/local/bin/fd \
    && ln -sf /usr/bin/batcat /usr/local/bin/bat \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# opencode 本体と、WebSocket / TypeScript 検証用のグローバル CLI を事前インストール
# ※ 別の配布元やバイナリ版を使う場合は、下の opencode-ai の行を差し替える。
RUN npm install -g \
      "opencode-ai@${OPENCODE_VERSION}" \
      wscat \
      tsx \
    && npm cache clean --force \
    && opencode --version

# ホスト側の所有者が異なっていても /workspace で git status / diff が動くようにする
RUN git config --global --add safe.directory /workspace

# セッションデータ・設定の永続化ボリューム用ディレクトリを事前に用意
RUN mkdir -p /root/.config/opencode /root/.local/share/opencode

WORKDIR /workspace

CMD ["sleep", "infinity"]
