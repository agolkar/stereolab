#!/usr/bin/env bash
# Installa la rete neurale del capitolo 11: Depth Anything V2 Small (licenza Apache-2.0).
# Scarica il file ONNX (99 MB) da Hugging Face e costruisce il motore TensorRT per questa Jetson.
# Da rieseguire dopo un aggiornamento di JetPack: cancella prima models/depth_anything_v2_small.engine
#
# Installs the neural network of chapter 11: Depth Anything V2 Small (Apache-2.0 licence).
# Downloads the ONNX file (99 MB) from Hugging Face and builds the TensorRT engine for this Jetson.
# Run it again after a JetPack update: delete models/depth_anything_v2_small.engine first.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p models
ONNX=models/depth_anything_v2_small.onnx
ENGINE=models/depth_anything_v2_small.engine
URL=https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx
if [ ! -f "$ONNX" ]; then
  echo "[1/2] scarico / downloading $URL"
  curl -fL --retry 3 -o "$ONNX.part" "$URL"
  mv "$ONNX.part" "$ONNX"
fi
if [ ! -f "$ENGINE" ]; then
  echo "[2/2] costruisco il motore TensorRT / building the TensorRT engine: alcuni minuti / a few minutes"
  trtexec --onnx="$ONNX" --shapes=pixel_values:1x3x392x518 --saveEngine="$ENGINE.part" > models/trtexec.log 2>&1 \
    || { tail -25 models/trtexec.log; exit 1; }
  mv "$ENGINE.part" "$ENGINE"
fi
echo "fatto / done: $ENGINE"
