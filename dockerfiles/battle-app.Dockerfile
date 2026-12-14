FROM node:22-bookworm-slim

# better-sqlite3 がプリビルドバイナリを落としてネイティブビルドに落ちた場合の
# 組立コンパイラ。curl は healthcheck の疎通確認用。
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# package.json / package-lock.json を先に固定してレイヤーキャッシュ効率化
COPY battle-app/package.json battle-app/package-lock.json ./
RUN npm install

COPY battle-app/ /app/

# 本番用静的アセット（dist/）をイメージビルド時に生成。dist/ は .dockerignore
# で除外されているため、ここでしか生成されない。
RUN npm run build

CMD ["npm", "run", "server"]
