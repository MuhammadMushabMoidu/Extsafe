from flask import Flask, render_template
from scanner_chrome import scan_chrome

app = Flask(__name__)

@app.route("/")
def dashboard():
    chrome_extensions = scan_chrome()
    return render_template(
        "dashboard.html",
        chrome=chrome_extensions
    )

if __name__ == "__main__":
    app.run(debug=True)
