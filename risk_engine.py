import os
import re
import json

from ml_model import ml_predict
from virustotal import vt_scan_file

# -------------------------------
# Dangerous permission keywords
# -------------------------------
DANGEROUS_KEYWORDS = [
    "<all_urls>",
    "webRequest",
    "webRequestBlocking",
    "cookies",
    "tabs",
    "history",
    "nativeMessaging"
]

# -------------------------------
# Suspicious static JS patterns
# -------------------------------
SUSPICIOUS_JS = [
    r"eval\(",
    r"atob\(",
    r"Function\(",
    r"document\.location",
    r"window\.location",
    r"XMLHttpRequest",
    r"fetch\("
]

# -------------------------------
# Simulated dynamic behavior rules
# (SAFE – no execution)
# -------------------------------
DYNAMIC_BEHAVIOR_RULES = {
    "fetch(": "Possible data exfiltration",
    "XMLHttpRequest": "Silent network communication",
    "chrome.webRequest": "Traffic interception",
    "setInterval(": "Persistent background activity",
    "setTimeout(": "Delayed execution",
    "navigator.clipboard": "Clipboard access",
    "document.cookie": "Cookie harvesting"
}

# =====================================================
# MAIN ANALYSIS FUNCTION
# =====================================================
def analyze_extension(manifest, path, browser):
    score = 0
    reasons = []

    # -------------------------------
    # Permission analysis (MV3)
    # -------------------------------
    permissions = manifest.get("permissions", [])
    host_permissions = manifest.get("host_permissions", [])

    for p in permissions + host_permissions:
        for key in DANGEROUS_KEYWORDS:
            if key in p:
                score += 15
                reasons.append(f"Suspicious permission: {p}")
                break

    # -------------------------------
    # JavaScript analysis
    # -------------------------------
    vt_result = None  # VirusTotal result (optional)

    for root, _, files in os.walk(path):
        for file in files:
            if not file.endswith(".js"):
                continue

            file_path = os.path.join(root, file)

            try:
                content = open(file_path, errors="ignore").read()
            except:
                continue

            # Static pattern detection
            for pattern in SUSPICIOUS_JS:
                if re.search(pattern, content):
                    score += 10
                    reasons.append(f"Suspicious JS pattern in {file}")
                    break

            # Simulated dynamic behavior detection
            for api, meaning in DYNAMIC_BEHAVIOR_RULES.items():
                if api in content:
                    score += 8
                    reasons.append(f"Dynamic behavior detected: {meaning}")

            # VirusTotal check (FIRST JS FILE ONLY)
            if vt_result is None:
                vt_result = vt_scan_file(file_path)

        if vt_result:
            break

    # -------------------------------
    # ML-inspired verdict
    # -------------------------------
    ml_score, verdict = ml_predict(score)
    score = min(score + ml_score, 100)
    reasons.append(f"ML Verdict: {verdict}")

    # -------------------------------
    # Risk level
    # -------------------------------
    if score >= 70:
        level = "High"
    elif score >= 40:
        level = "Medium"
    else:
        level = "Low"

    return {
        "name": resolve_name(manifest, path),
        "version": manifest.get("version", "N/A"),
        "browser": browser,
        "risk": score,
        "level": level,
        "reasons": reasons,
        "vt": vt_result
    }

# =====================================================
# Resolve localized extension name
# =====================================================
def resolve_name(manifest, path):
    name = manifest.get("name", "Unknown")

    if name.startswith("__MSG_"):
        key = name.replace("__MSG_", "").replace("__", "")
        locale_file = os.path.join(
            path, "_locales", "en", "messages.json"
        )

        if os.path.exists(locale_file):
            try:
                data = json.load(open(locale_file, encoding="utf-8"))
                return data.get(key, {}).get("message", name)
            except:
                pass

    return name
