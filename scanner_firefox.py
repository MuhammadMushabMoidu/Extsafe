import os, json
from risk_engine import analyze_extension

FIREFOX_BASE = os.path.join(
    os.environ["APPDATA"],
    "Mozilla",
    "Firefox",
    "Profiles"
)

def scan_firefox():
    results = []

    if not os.path.exists(FIREFOX_BASE):
        return results

    for profile in os.listdir(FIREFOX_BASE):
        ext_dir = os.path.join(FIREFOX_BASE, profile, "extensions")

        if not os.path.isdir(ext_dir):
            continue

        for file in os.listdir(ext_dir):
            if file.endswith(".json"):
                try:
                    with open(os.path.join(ext_dir, file), encoding="utf-8") as f:
                        data = json.load(f)

                    results.append(
                        analyze_extension(data, ext_dir, "Firefox")
                    )
                except:
                    pass

    return results
