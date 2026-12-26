#!/usr/bin/env bash
# Builds the portable Windows zip on Linux (no Windows or GitHub Actions needed):
# embeddable CPython 3.13 for Windows + win_amd64 wheels + the app.  Usage: tools/build_portable.sh [outdir]
set -euo pipefail
APP="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$APP/../pkg-work}"; PYV=3.13.9
mkdir -p "$OUT" && cd "$OUT"
[ -f python-$PYV-embed-amd64.zip ] || curl -sSLO https://www.python.org/ftp/python/$PYV/python-$PYV-embed-amd64.zip
rm -rf wheels ocr-wheels
${PIP:-python3 -m pip} download --platform win_amd64 --only-binary=:all: --python-version 3.13 --implementation cp --abi cp313 \
  -d wheels -r "$APP/requirements.txt" colorama tzdata
# picture reader (v1.3.1) in its own folder python\Lib\ocr-packages – only the picture-reading worker process loads it.
# OCR engine (models included in the wheel) with --no-deps: it asks for opencv-python, the headless build provides cv2.
${PIP:-python3 -m pip} download --platform win_amd64 --only-binary=:all: --python-version 3.13 --implementation cp --abi cp313 \
  -d ocr-wheels -r "$APP/requirements-ocr.txt"
${PIP:-python3 -m pip} download --platform win_amd64 --only-binary=:all: --python-version 3.13 --implementation cp --abi cp313 \
  --no-deps -d ocr-wheels rapidocr_onnxruntime==1.2.3
# include the latest learned HS rates (offline; skips files already learned). LEARN=0 to skip.
if [ "${LEARN:-1}" = "1" ]; then ( cd "$APP" && ${PY:-python3} tools/learn_rates.py --quiet ) || true; fi
${PY:-python3} -c "import json;m=json.load(open('$APP/dutycalc/data_seed/rates_meta.json'));print('Bundled rates updated', m.get('rates_updated'), '-', m.get('hs_codes'), 'HS codes')" 2>/dev/null || echo "No rates_meta.json (rates label not shown)"
rm -rf DutyCalculator && mkdir -p DutyCalculator/python DutyCalculator/app
unzip -q python-$PYV-embed-amd64.zip -d DutyCalculator/python
mkdir -p DutyCalculator/python/Lib/site-packages
for w in wheels/*.whl; do unzip -q -o "$w" -d DutyCalculator/python/Lib/site-packages; done
mkdir -p DutyCalculator/python/Lib/ocr-packages
for w in ocr-wheels/*.whl; do unzip -q -o "$w" -d DutyCalculator/python/Lib/ocr-packages; done
# the base folder must not contain numpy (openpyxl would load it into the program)
test ! -e DutyCalculator/python/Lib/site-packages/numpy
# Microsoft C++ runtime (redistributable) for onnxruntime (MSVCP140.dll / MSVCP140_1.dll), so the picture reader works on PCs
# without the Visual C++ Redistributable installed. Placed next to python.exe.
mkdir -p msvcrt && ${PIP:-python3 -m pip} download --platform win_amd64 --only-binary=:all: --python-version 3.13 --implementation cp \
  --no-deps -d msvcrt "msvc-runtime==14.51.36231" >/dev/null
rm -rf msvcrt/x && unzip -q -o msvcrt/msvc_runtime-14.51.36231-*.whl -d msvcrt/x
cp msvcrt/x/msvc_runtime-*.data/data/msvcp140*.dll msvcrt/x/msvc_runtime-*.data/data/concrt140.dll msvcrt/x/msvc_runtime-*.data/data/vcomp140.dll DutyCalculator/python/
cp msvcrt/x/msvc_runtime-*.dist-info/licenses/LICENSE DutyCalculator/python/MSVC-RUNTIME-LICENSE.txt
printf 'python313.zip\r\n.\r\nLib\\site-packages\r\n..\\app\r\nimport site\r\n' > DutyCalculator/python/python313._pth
cp -r "$APP/dutycalc" "$APP/run.py" "$APP/template" DutyCalculator/app/
cp "$APP/packaging/"*.bat "$APP/packaging/"*.txt DutyCalculator/ 2>/dev/null || true
cp "$APP/../docs/"*.pdf "$APP/README.md" DutyCalculator/ 2>/dev/null || true
find DutyCalculator -name __pycache__ -prune -exec rm -rf {} +
rm -f DutyCalculator-Windows-portable.zip && python3 -c "import shutil; shutil.make_archive('DutyCalculator-Windows-portable', 'zip', '.', 'DutyCalculator')"
echo "Built $OUT/DutyCalculator-Windows-portable.zip"
