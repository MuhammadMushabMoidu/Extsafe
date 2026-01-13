import requests
import hashlib
import time

VT_API_KEY = "1ba6a7abd3e9f5b8544d9813b724e7052acdea94b3208c2b0c555a064bff1448"
VT_URL = "https://www.virustotal.com/api/v3/files/"

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8192), b""):
            h.update(chunk)
    return h.hexdigest()

def vt_scan_file(path):
    file_hash = sha256_file(path)
    headers = {"x-apikey": VT_API_KEY}

    r = requests.get(VT_URL + file_hash, headers=headers)
    if r.status_code == 200:
        data = r.json()
        stats = data["data"]["attributes"]["last_analysis_stats"]
        return {
            "malicious": stats["malicious"],
            "suspicious": stats["suspicious"],
            "undetected": stats["undetected"]
        }

    # Upload if not found
    with open(path, "rb") as f:
        upload = requests.post(
            "https://www.virustotal.com/api/v3/files",
            headers=headers,
            files={"file": f}
        )

    time.sleep(15)
    return {"malicious": 0, "suspicious": 0}
