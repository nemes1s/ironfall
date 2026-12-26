#!/bin/sh
# Podman for wrangler, which passes one build flag Podman does not know:
#   export WRANGLER_DOCKER_BIN="$PWD/podman.sh"
for a; do shift; case "$a" in --provenance*) ;; *) set -- "$@" "$a" ;; esac; done
exec podman "$@"
