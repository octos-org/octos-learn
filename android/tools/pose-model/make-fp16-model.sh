#!/usr/bin/env bash
# Makes the Android app's pose model: MediaPipe's pose_landmarker_lite.task (the
# one the web build ships) with both of its models tagged for half precision.
#
# TFLite's XNNPACK runs a model in FP16 when the model's metadata says
# "reduced_precision_support" = "fp16accfp16" and the CPU has native FP16
# arithmetic (ARMv8.2, e.g. the TV's Cortex-A55). MediaPipe ships the landmark
# model as "fp16accfp32", which XNNPACK runs in FP32, and the detector untagged.
# Measured on the TV (benchmark_model, 2 threads): landmarks 89 → 44 ms,
# detector about 120 → 44 ms. MediaPipe's Android API has no precision switch,
# so the tag in the model is how the app asks for it.
#
# Needs flatc (brew install flatbuffers) and python3. Usage:
#   android/tools/pose-model/make-fp16-model.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
source_task="$repo/public/models/avatar-body/pose_landmarker_lite.task"
out_dir="$repo/android/app/src/main/native-assets/native"
out_task="$out_dir/pose_landmarker_lite_fp16.task"
schema_url="https://raw.githubusercontent.com/tensorflow/tensorflow/v2.20.0/tensorflow/compiler/mlir/lite/schema/schema.fbs"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -sSfL "$schema_url" -o "$work/schema.fbs"
unzip -q "$source_task" -d "$work/models"

for name in pose_detector pose_landmarks_detector; do
  flatc --json --strict-json --raw-binary -o "$work" "$work/schema.fbs" -- "$work/models/$name.tflite"
  python3 "$here/tag_fp16.py" "$work/$name.json"
  flatc -b -o "$work/tagged" "$work/schema.fbs" "$work/$name.json"
done

mkdir -p "$out_dir"
rm -f "$out_task"
# Stored, not deflated, like MediaPipe's own bundle (the app maps it from the APK),
# with fixed dates so the same input always makes the same file.
touch -t 202304271838.00 "$work/tagged/"*.tflite
(cd "$work/tagged" && TZ=UTC zip -q -0 -X "$out_task" pose_detector.tflite pose_landmarks_detector.tflite)
shasum -a 256 "$out_task"
