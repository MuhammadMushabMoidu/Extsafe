import os, json
from risk_engine import analyze_extension

CHROME_BASE = os.path.join(
    os.environ["LOCALAPPDATA"],
    "Google", "Chrome", "User Data"
)

PREFERRED_PROFILES = ["Default", "Profile 1", "Profile 2", "Profile 3"]

def scan_chrome():
    results = []

    if not os.path.exists(CHROME_BASE):
        return results

    for profile in PREFERRED_PROFILES:
        profile_path = os.path.join(CHROME_BASE, profile)
        ext_root = os.path.join(profile_path, "Extensions")

        if not os.path.isdir(ext_root):
            continue

        for ext_id in os.listdir(ext_root):
            ext_dir = os.path.join(ext_root, ext_id)

            if not os.path.isdir(ext_dir):
                continue

            for version in os.listdir(ext_dir):
                version_dir = os.path.join(ext_dir, version)
                manifest_path = os.path.join(version_dir, "manifest.json")

                if not os.path.exists(manifest_path):
                    continue

                try:
                    with open(manifest_path, encoding="utf-8") as f:
                        manifest = json.load(f)

                    results.append(
                        analyze_extension(
                            manifest,
                            version_dir,
                            "Chrome"
                        )
                    )
                except:
                    pass

    return results
