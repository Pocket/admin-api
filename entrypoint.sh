#!/bin/bash
# Runs the Sentry coprocessor next to the router. Exits when either stops so
# ECS replaces the task: the router fails requests while the coprocessor is down.
node /coprocessor/index.js &
/dist/router_wrapper.sh "$@" &

trap 'kill $(jobs -p); wait' TERM INT
wait -n
exit $?
