"""
Trains the risk model and saves risk_model.pkl (loaded automatically by main.py).

Run:  python train_model.py

NOTE: This uses SYNTHETIC data (rule-based + noise) because real crime data is hard to
get at street level. Say so in your report: it is a prediction PROTOTYPE.
To use real data, replace generate_data() with pd.read_csv("your_data.csv") and keep
the same 6 feature columns in the same order.
"""
import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split

# >>> Change these to your own city's centre <<<
CITY_LAT, CITY_LNG = 28.61, 77.21
# A few "high crime hotspots" (offset in degrees from city centre) - edit freely
HOTSPOTS = [(0.03, 0.02), (-0.04, 0.05), (0.06, -0.03)]

FEATURES = ["hour", "day", "lat", "lng", "crowd", "light"]  # order matters!


def generate_data(n: int = 8000, seed: int = 42):
    rng = np.random.default_rng(seed)
    hour = rng.integers(0, 24, n)
    day = rng.integers(0, 7, n)
    lat = CITY_LAT + rng.normal(0, 0.08, n)
    lng = CITY_LNG + rng.normal(0, 0.08, n)
    crowd = rng.integers(0, 3, n)      # 0 empty, 1 normal, 2 crowded
    light = rng.integers(0, 2, n)      # 0 dark, 1 lit

    score = np.zeros(n)
    score += np.where((hour >= 22) | (hour < 5), 2.0, 0)
    score += np.where(((hour >= 19) & (hour < 22)) | ((hour >= 5) & (hour < 6)), 1.0, 0)
    score += np.where(crowd == 0, 1.0, 0) - np.where(crowd == 2, 0.5, 0)
    score += np.where(light == 0, 1.0, 0)
    score += np.where(day >= 5, 0.3, 0)              # weekend nights slightly riskier
    for dlat, dlng in HOTSPOTS:                      # near a hotspot -> riskier
        dist = np.sqrt((lat - (CITY_LAT + dlat)) ** 2 + (lng - (CITY_LNG + dlng)) ** 2)
        score += np.where(dist < 0.02, 1.5, 0)
    score += rng.normal(0, 0.4, n)                   # noise

    risk = np.where(score < 1.5, 0, np.where(score < 3.0, 1, 2))
    X = np.column_stack([hour, day, lat, lng, crowd, light])
    return X, risk


if __name__ == "__main__":
    X, y = generate_data()
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
    model = RandomForestClassifier(n_estimators=60, max_depth=10, min_samples_leaf=10, random_state=42, n_jobs=-1)
    model.fit(Xtr, ytr)
    pred = model.predict(Xte)
    print("Accuracy:", round(accuracy_score(yte, pred), 3))
    print(classification_report(yte, pred, target_names=["Low", "Medium", "High"]))
    print("Feature importance:",
          dict(zip(FEATURES, np.round(model.feature_importances_, 3))))
    joblib.dump(model, "risk_model.pkl")
    print("Saved risk_model.pkl")
