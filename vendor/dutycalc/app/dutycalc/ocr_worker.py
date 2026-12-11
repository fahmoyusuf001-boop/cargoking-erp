"""Reads one packing-list picture / scanned PDF and prints the result as JSON (one line). Run by the server as a separate
process (python -m dutycalc.ocr_worker <file>) so the picture reader is never loaded into the program itself."""
import json, os, sys


def main():
    path = sys.argv[1]
    from dutycalc import loose_ocr as O
    O.add_ocr_path()                     # before anything imports openpyxl (it looks for numpy once)
    from dutycalc import loose as LC
    try:
        r = LC.parse_visual_local(path, os.path.splitext(path)[1].lower())
    except O.OcrUnavailable as e:
        r = {"error": str(e), "kind": "unavailable"}
    except ValueError as e:
        r = {"error": str(e), "kind": "unreadable"}
    sys.stdout.write("\n" + json.dumps(r, ensure_ascii=True) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
