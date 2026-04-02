# 🛡️ ExtSafe – Browser Extension Risk Checker

ExtSafe is a cybersecurity-focused browser extension that analyzes installed extensions and identifies potential security risks such as dangerous permissions, suspicious scripts, and unsafe behaviors.

Built for security learners, ethical hackers, and researchers, ExtSafe helps you understand how browser extensions can impact user privacy and security.

---

## 🚀 Features

- 🔍 Permission Analysis – Detects sensitive and over-privileged permissions  
- ⚠️ Risk Scoring System – Classifies extensions into Low / Medium / High risk  
- 🧠 Heuristic Detection – Identifies suspicious patterns and behaviors  
- 📊 Interactive Dashboard – Visual charts (Threat Distribution & Severity Ratio)  
- 🔐 Privacy Focused – No external API calls, no tracking  

---

## 🧩 How It Works

1. Collects installed extensions  
2. Reads manifest.json  
3. Extracts permissions & scripts  
4. Applies risk analysis logic  
5. Generates a risk score  
6. Displays results in dashboard  

---

## 📊 Risk Levels

| Level   | Description |
|--------|------------|
| 🟢 Low | Minimal permissions, safe behavior |
| 🟡 Medium | Moderate risk, needs review |
| 🔴 High | Dangerous permissions or suspicious activity |

---

## ⚙️ Installation

### Chrome / Chromium

1. Clone the repository:
   ```bash
   git clone https://github.com/MuhammadMushab/extsafe.git
   ```

2. Open Chrome:
   ```
   chrome://extensions/
   ```

3. Enable Developer Mode  

4. Click Load unpacked  

5. Select the project folder  

---

## 🛠️ Technologies Used

- HTML  
- CSS  
- JavaScript  
- Chrome Extension APIs  

---

## 🛡️ Security Focus

ExtSafe is designed based on common security risks found in browser extensions:

- Over-permission abuse  
- Script injection risks  
- Data access vulnerabilities  
- Tracking behavior detection  

---

## ⚠️ Limitations

- Cannot fully detect obfuscated malware  
- Limited to static and heuristic analysis  
- No real-time network inspection  

---

## 🔮 Future Improvements

- AI-based risk detection  
- Cloud threat intelligence  
- Firefox support  
- Detailed export reports  

---

## 🤝 Contributing

Contributions are welcome!

1. Fork the repo  
2. Create a new branch  
3. Commit changes  
4. Open a Pull Request  

---


## 👨‍💻 Author

Muhammad Mushab Moidu  

---

## ⭐ Support

If you like this project, give it a star on GitHub!
