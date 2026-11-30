"""Tags a TFLite model (as flatc JSON) for FP16 inference with FP16 accumulation.

Sets the model metadata "reduced_precision_support" to "fp16accfp16" in place,
replacing an existing value or adding the entry and its buffer.
"""

import json
import sys

KEY = "reduced_precision_support"
VALUE = list(b"fp16accfp16")


def main(path: str) -> None:
    with open(path) as source:
        model = json.load(source)
    entries = model.setdefault("metadata", [])
    for entry in entries:
        if entry["name"] == KEY:
            model["buffers"][entry["buffer"]] = {"data": VALUE}
            break
    else:
        model["buffers"].append({"data": VALUE})
        entries.append({"name": KEY, "buffer": len(model["buffers"]) - 1})
    with open(path, "w") as target:
        json.dump(model, target)


if __name__ == "__main__":
    main(sys.argv[1])
