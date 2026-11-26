#!/bin/sh
# Demiurge stage wrapper: the launcher execs this with no args; the engine needs the "run" subcommand.
exec /opt/demiurge/bin/pmor-engine run "$@"
