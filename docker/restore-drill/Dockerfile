# Restore drill for the Railway deployment (docs/operations/railway-restore-drill.md).
#
# One throwaway container that holds a scratch PostgreSQL (the same image and
# role bootstrap as docker/db) and a PostgREST in front of it. drill.sh dumps
# the live database over the private network, restores the dump into the
# scratch, compares every table, and then waits for a second throwaway app
# service to boot against it. scripts/railway-restore-drill.mjs creates both
# services, reads the result from their logs and deletes them.
#
# Railway root directory is docker/restore-drill (so this folder's railway.json
# wins over the repository's), hence 00-roles.sh is a copy of
# docker/db/init/00-roles.sh; scripts/restore-drill-files.test.ts keeps it equal.
ARG POSTGREST_VERSION=v14.18
FROM postgrest/postgrest:${POSTGREST_VERSION} AS postgrest

FROM postgres:18-alpine

ARG PGVECTOR_VERSION=0.8.1

RUN apk add --no-cache --virtual .pgvector-build git build-base postgresql-dev \
 && git clone --branch "v${PGVECTOR_VERSION}" --depth 1 https://github.com/pgvector/pgvector.git /tmp/pgvector \
 && cd /tmp/pgvector \
 && make OPTFLAGS="" with_llvm=no \
 && make install with_llvm=no \
 && echo "trusted = true" >> "$(pg_config --sharedir)/extension/vector.control" \
 && cd / \
 && rm -rf /tmp/pgvector \
 && apk del .pgvector-build

COPY --from=postgrest /bin/postgrest /usr/local/bin/postgrest
COPY 00-roles.sh /docker-entrypoint-initdb.d/00-roles.sh
COPY drill.sh /usr/local/bin/drill.sh
RUN chmod +x /usr/local/bin/drill.sh

ENTRYPOINT []
CMD ["/usr/local/bin/drill.sh"]
