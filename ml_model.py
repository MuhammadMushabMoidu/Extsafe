def ml_predict(score):
    if score >= 60:
        return 20, "Likely Malicious"
    elif score >= 35:
        return 10, "Suspicious"
    else:
        return 0, "Benign"
