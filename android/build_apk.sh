#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
BUILD_DIR="$ANDROID_DIR/build"
SDK_DIR="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$SDK_DIR/build-tools/35.0.0"
PLATFORM_JAR="$SDK_DIR/platforms/android-35/android.jar"
OUT_APK="$ROOT_DIR/Nekorabli.apk"

echo "[1/7] Preparing build directory and web assets..."
rm -rf "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" "$BUILD_DIR/assets" "$BUILD_DIR/compiled_res"
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" "$BUILD_DIR/assets/web" "$BUILD_DIR/compiled_res"
cp -r "$ROOT_DIR/frontend/dist/"* "$BUILD_DIR/assets/web/"
python3 - <<'PY' "$BUILD_DIR/assets/web/index.html"
import re, sys
p = sys.argv[1]
s = open(p, "r", encoding="utf-8").read()
# Strip external Google Fonts links so WebView never stalls on blocked font requests
s = re.sub(r'\s*<link[^>]*fonts\.google[^>]*>\s*', '\n', s)
s = re.sub(r'\s*<link[^>]*fonts\.gstatic[^>]*>\s*', '\n', s)
# Strip crossorigin attributes so local shouldInterceptRequest assets stay strictly same-origin
s = s.replace(' crossorigin', '')
open(p, "w", encoding="utf-8").write(s)
PY

echo "[2/7] Generating multi-density PNG launcher icons..."
python3 - <<'PY' "$ANDROID_DIR/res"
import os, struct, sys, zlib

res_dir = sys.argv[1]
bg = (15, 118, 110, 255)   # #0F766E
fg = (255, 255, 255, 255)

def in_round_rect(x, y, cx, cy, hw, hh, r):
    dx = max(abs(x - cx) - (hw - r), 0)
    dy = max(abs(y - cy) - (hh - r), 0)
    return (dx * dx + dy * dy) <= r * r

def in_tri(px, py, ax, ay, bx, by, cx, cy):
    def sign(x1, y1, x2, y2, x3, y3):
        return (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3)
    d1 = sign(px, py, ax, ay, bx, by)
    d2 = sign(px, py, bx, by, cx, cy)
    d3 = sign(px, py, cx, cy, ax, ay)
    has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (has_neg and has_pos)

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

def render_icon(size, out_path):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            nx = (x + 0.5) / size * 32.0
            ny = (y + 0.5) / size * 32.0
            if not in_round_rect(nx, ny, 16, 16, 14, 14, 4.5):
                raw.extend((0, 0, 0, 0))
                continue
            body = in_round_rect(nx, ny, 16, 19.2, 7.5, 4.6, 3.0)
            left_ear = in_tri(nx, ny, 8.5, 19.0, 8.5, 11.8, 13.4, 15.2)
            right_ear = in_tri(nx, ny, 23.5, 19.0, 23.5, 11.8, 18.6, 15.2)
            play = in_tri(nx, ny, 14.3, 17.2, 18.9, 19.4, 14.3, 21.6)
            if (body or left_ear or right_ear) and not play:
                raw.extend(fg)
            else:
                raw.extend(bg)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(png)

for density, sz in [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]:
    render_icon(sz, os.path.join(res_dir, density, "ic_launcher.png"))
PY

echo "[3/7] Compiling and linking Android resources (aapt2)..."
"$BUILD_TOOLS/aapt2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/compiled_res/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  "$BUILD_DIR/compiled_res/res.zip"

echo "[4/7] Compiling Java sources (javac)..."
find "$BUILD_DIR/gen" "$ANDROID_DIR/src" -name "*.java" > "$BUILD_DIR/sources.txt"
javac --release 11 -encoding UTF-8 -cp "$PLATFORM_JAR" -d "$BUILD_DIR/obj" @"$BUILD_DIR/sources.txt"

echo "[5/7] Converting bytecode to DEX (d8)..."
find "$BUILD_DIR/obj" -name "*.class" > "$BUILD_DIR/classes.txt"
"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --min-api 24 --output "$BUILD_DIR/dex" @"$BUILD_DIR/classes.txt"

echo "[6/7] Packaging and zipaligning APK..."
cp "$BUILD_DIR/base.apk" "$BUILD_DIR/unsigned.apk"
(cd "$BUILD_DIR/dex" && zip -q -u "$BUILD_DIR/unsigned.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -p -f 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

echo "[7/7] Signing and verifying Nekorabli.apk..."
KEYSTORE="$BUILD_DIR/nekorabli-debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass nekorabli \
    -alias nekorabli \
    -keypass nekorabli \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Nekorabli,O=Nekorabli,C=US" >/dev/null 2>&1
fi

"$BUILD_TOOLS/apksigner" sign \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --ks "$KEYSTORE" \
  --ks-pass pass:nekorabli \
  --key-pass pass:nekorabli \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --print-certs "$OUT_APK"
"$BUILD_TOOLS/aapt2" dump badging "$OUT_APK" | head -n 10
ls -lh "$OUT_APK"
