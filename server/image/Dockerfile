# The Entelia server image: every part of a server deployment, one command each (entelia_runtime.server).
# Built from dist/stage alone (scripts/stage.py); nothing is fetched but the base image's packages.
FROM python:3.12-slim-bookworm
# bubblewrap: the Sandbox. git and the usual tools are what its commands can use (/usr is mounted read-only)
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap tini git ripgrep jq && rm -rf /var/lib/apt/lists/*
COPY wheels third-party /opt/entelia/wheels/
COPY requirements.txt /opt/entelia/
RUN pip install --no-cache-dir --no-index --find-links /opt/entelia/wheels --require-hashes -r /opt/entelia/requirements.txt \
 && pip install --no-cache-dir --no-index --no-deps /opt/entelia/wheels/entelia*.whl && pip check && rm -rf /opt/entelia/wheels
COPY bin /opt/entelia/bin
COPY ui /opt/entelia/ui
COPY definitions /opt/entelia/definitions
COPY release.lock /opt/entelia/
RUN useradd --uid 10001 --no-create-home entelia \
 && install -d -o entelia -g entelia /run/entelia /var/lib/entelia /var/lib/entelia/keys /var/lib/entelia/engine /var/lib/entelia/data
USER 10001
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# freed memory goes back to the system (common/runtime local.py, MALLOC)
ENV MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072 MALLOC_MMAP_THRESHOLD_=131072
ENTRYPOINT ["tini", "--", "entelia-runtime"]
