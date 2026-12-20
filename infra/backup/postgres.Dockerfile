# PostgreSQL with WAL-G for backups (ROADMAP P7-02; docs/adr/0056). Build for the database host:
#   docker build -f infra/backup/postgres.Dockerfile -t arena-postgres infra/backup
# WAL-G v3.0.10 (released 18 November 2026), the Ubuntu 22.04 build, which runs on the official
# Debian-based image; the download is checked against the release's SHA-256 before it is used.
FROM postgres:18
ARG TARGETARCH
ARG WALG_VERSION=v3.0.10
ARG WALG_SHA256_AMD64=5dac31ca337fda10a0e22cf722ee751cd64d4b972fb99fe3cedac1f73f5a2fa4
ARG WALG_SHA256_ARM64=d1b720fc1f6f716939fbf29c32b755994dd96a9b374de03cdab607d036bfaea7
RUN set -eu; \
    apt-get update; apt-get install -y --no-install-recommends ca-certificates curl; \
    case "${TARGETARCH:-amd64}" in \
      amd64) arch=amd64; sum="$WALG_SHA256_AMD64" ;; \
      arm64) arch=aarch64; sum="$WALG_SHA256_ARM64" ;; \
      *) echo "unsupported architecture $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/walg.tgz "https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/wal-g-pg-22.04-${arch}.tar.gz"; \
    echo "${sum}  /tmp/walg.tgz" | sha256sum -c -; \
    tar -xzf /tmp/walg.tgz -C /tmp; \
    install -m 0755 "/tmp/wal-g-pg-22.04-${arch}" /usr/local/bin/wal-g; \
    rm -f /tmp/walg.tgz "/tmp/wal-g-pg-22.04-${arch}"; \
    apt-get purge -y curl; apt-get autoremove -y; rm -rf /var/lib/apt/lists/*
# The scripts; backup.env (with the real settings) is mounted next to them at run time. The
# archiving settings are passed as -c flags (README.md here), since the image has no conf.d folder.
COPY --chmod=0755 walg.sh backup.sh restore.sh /opt/arena/backup/
COPY postgresql.backup.conf /opt/arena/backup/
