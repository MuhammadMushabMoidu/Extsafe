import requests

API_KEY = "1ba6a7abd3e9f5b8544d9813b724e7052acdea94b3208c2b0c555a064bff1448"

headers = {
    "x-apikey": API_KEY
}

# Test with a known public hash (EICAR test string hash)
TEST_HASH = "275a021bbfb6489e54d471899f7db9d0"

url = f"https://www.virustotal.com/api/v3/files/{TEST_HASH}"
r = requests.get(url, headers=headers)

print("Status Code:", r.status_code)

if r.status_code == 200:
    stats = r.json()["data"]["attributes"]["last_analysis_stats"]
    print("VirusTotal Stats:", stats)
else:
    print("Error:", r.text)
