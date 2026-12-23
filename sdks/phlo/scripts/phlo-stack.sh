#!/usr/bin/env bash
# Run Phlo's lakehouse pieces as plain processes (no Docker), to test the load
# into Phlo's own Iceberg tables and query it in Trino:
#
#   scripts/phlo-stack.sh up      # S3 (moto), Nessie, Trino 476
#   . scripts/phlo-stack.sh env   # the PHLO_* settings for this shell
#   scripts/phlo-stack.sh down
#
# Needs Java 21 (Nessie) and Java 24+ (Trino), curl, and `pip install "moto[server]" boto3`.
# Downloads about 1.1 GB into $STACK (default /tmp/phlo-stack) on first use.
set -euo pipefail
STACK="${STACK:-/tmp/phlo-stack}"
NESSIE_VERSION="${NESSIE_VERSION:-0.110.2}"
TRINO_VERSION="${TRINO_VERSION:-476}"
JAVA21="${JAVA21:-/usr/lib/jvm/java-21-openjdk-amd64}"
JAVA25="${JAVA25:-/usr/lib/jvm/java-25-openjdk-amd64}"
MAVEN="${MAVEN:-https://repo1.maven.org/maven2}"
# Maven Central redirects the Trino tarball to GitHub; this mirror serves it directly.
TRINO_MIRROR="${TRINO_MIRROR:-https://maven-central.storage-download.googleapis.com/maven2}"

env_vars() {
  export PHLO_ICEBERG_S3_ENDPOINT=http://127.0.0.1:10001 PHLO_ICEBERG_S3_ACCESS_KEY=minio \
    PHLO_ICEBERG_S3_SECRET_KEY=minio123 PHLO_ICEBERG_CATALOG_URI=http://localhost:19120/iceberg \
    PHLO_ICEBERG_WAREHOUSE_PATH=s3://lake/warehouse PHLO_OBSERVATORY_SETTINGS_BACKEND=memory
}

up() {
  mkdir -p "$STACK"; cd "$STACK"
  [ -f nessie.jar ] || curl -fsSL -o nessie.jar "$MAVEN/org/projectnessie/nessie/nessie-quarkus/$NESSIE_VERSION/nessie-quarkus-$NESSIE_VERSION-runner.jar"
  if [ ! -d "trino-server-$TRINO_VERSION" ]; then
    curl -fsSL -o trino.tar.gz "$TRINO_MIRROR/io/trino/trino-server/$TRINO_VERSION/trino-server-$TRINO_VERSION.tar.gz"
    tar xzf trino.tar.gz
  fi
  nohup moto_server -H 127.0.0.1 -p 10001 > moto.log 2>&1 & echo $! > moto.pid
  sleep 4
  python3 - <<'PY'
import boto3
boto3.client("s3", endpoint_url="http://127.0.0.1:10001", aws_access_key_id="minio",
             aws_secret_access_key="minio123", region_name="us-east-1").create_bucket(Bucket="lake")
PY
  # The S3 secret reaches Nessie as environment variables; as system properties it is rejected.
  env 'nessie.catalog.secrets.access-key.name=minio' 'nessie.catalog.secrets.access-key.secret=minio123' \
    nohup "$JAVA21/bin/java" -Dnessie.version.store.type=IN_MEMORY \
    -Dnessie.catalog.default-warehouse=warehouse \
    -Dnessie.catalog.warehouses.warehouse.location=s3://lake/warehouse \
    -Dnessie.catalog.service.s3.default-options.endpoint=http://127.0.0.1:10001/ \
    -Dnessie.catalog.service.s3.default-options.path-style-access=true \
    -Dnessie.catalog.service.s3.default-options.region=us-east-1 \
    -Dnessie.catalog.service.s3.default-options.access-key=urn:nessie-secret:quarkus:nessie.catalog.secrets.access-key \
    -Dnessie.server.authorization.enabled=false -jar nessie.jar > nessie.log 2>&1 & echo $! > nessie.pid
  local t="$STACK/trino-server-$TRINO_VERSION"
  mkdir -p "$t/etc/catalog"
  printf 'node.environment=test\nnode.id=n1\nnode.data-dir=%s/trino-data\n' "$STACK" > "$t/etc/node.properties"
  printf -- '-server\n-Xmx3G\n-XX:+UseG1GC\n-XX:+ExitOnOutOfMemoryError\n--add-opens=java.base/java.nio=ALL-UNNAMED\n-Djdk.attach.allowAttachSelf=true\n--sun-misc-unsafe-memory-access=allow\n--enable-native-access=ALL-UNNAMED\n' > "$t/etc/jvm.config"
  printf 'coordinator=true\nnode-scheduler.include-coordinator=true\nhttp-server.http.port=8080\ndiscovery.uri=http://localhost:8080\n' > "$t/etc/config.properties"
  # The same catalogue Phlo's Trino service points at: Nessie's Iceberg REST endpoint.
  printf 'connector.name=iceberg\niceberg.catalog.type=rest\niceberg.rest-catalog.uri=http://localhost:19120/iceberg\niceberg.rest-catalog.warehouse=warehouse\nfs.native-s3.enabled=true\ns3.endpoint=http://127.0.0.1:10001\ns3.region=us-east-1\ns3.path-style-access=true\ns3.aws-access-key=minio\ns3.aws-secret-key=minio123\n' > "$t/etc/catalog/iceberg.properties"
  (cd "$t" && JAVA_HOME="$JAVA25" PATH="$JAVA25/bin:$PATH" nohup bin/launcher run > "$STACK/trino.log" 2>&1 & echo $! > "$STACK/trino.pid")
  for _ in $(seq 1 60); do curl -sf localhost:19120/iceberg/v1/config >/dev/null && grep -q "SERVER STARTED" "$STACK/trino.log" && echo up && return; sleep 3; done
  echo "stack did not come up; see $STACK/*.log" >&2; exit 1
}

down() { cd "$STACK"; for p in moto nessie; do [ -f $p.pid ] && kill "$(cat $p.pid)" 2>/dev/null || true; done; pkill -f "trino-server-$TRINO_VERSION" || true; }

case "${1:-}" in
  up) up ;;
  down) down ;;
  env) env_vars ;;
  *) echo "usage: $0 up|down|env" >&2; exit 2 ;;
esac
