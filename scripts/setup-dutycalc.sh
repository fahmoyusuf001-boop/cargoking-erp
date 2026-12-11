#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
PY=python3
if ! command -v python3 >/dev/null 2>&1; then
  PY="$PWD/vendor/python/bin/python3"
  if [ ! -x "$PY" ]; then
    mkdir -p vendor/python
    curl -fsSL -o /tmp/cpython.tgz https://github.com/astral-sh/python-build-standalone/releases/download/20241016/cpython-3.12.7+20241016-x86_64-unknown-linux-gnu-install_only.tar.gz
    tar -xzf /tmp/cpython.tgz -C vendor/python --strip-components=1
  fi
fi
"$PY" -m pip install --user -q -r vendor/dutycalc/app/requirements.txt || "$PY" -m pip install --break-system-packages -q -r vendor/dutycalc/app/requirements.txt
echo "duty calculator python packages ready"
