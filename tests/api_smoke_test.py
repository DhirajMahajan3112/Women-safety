"""
End-to-end smoke test for the Suraksha API.

Usage:
    python tests/api_smoke_test.py [base_url]

It registers a throw-away user, exercises every endpoint the mobile app uses
and prints a PASS/FAIL line for each one.
"""
import random
import sys
import time

import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")

passed = failed = 0


def check(label, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
        print(f"  PASS  {label}")
    else:
        failed += 1
        print(f"  FAIL  {label}  {detail}")
    return ok


def main():
    client = httpx.Client(base_url=BASE, timeout=30.0)
    phone = "9" + str(random.randint(100000000, 999999999))
    password = "secret123"

    print(f"\nTesting {BASE}\n")

    print("health")
    r = client.get("/")
    check("GET /", r.status_code == 200, r.text[:120])

    print("auth")
    r = client.post("/auth/register", json={"name": "Smoke Test", "phone": phone,
                                            "password": password})
    if not check("POST /auth/register", r.status_code == 200, r.text[:160]):
        return
    token = r.json()["token"]
    auth = {"Authorization": f"Bearer {token}"}

    r = client.get("/auth/me", headers=auth)
    check("GET /auth/me", r.status_code == 200 and r.json()["name"] == "Smoke Test", r.text[:120])

    r = client.patch("/auth/profile", json={"name": "Smoke Updated",
                                             "email": "smoke@example.com"}, headers=auth)
    check("PATCH /auth/profile", r.status_code == 200 and r.json()["name"] == "Smoke Updated",
          r.text[:120])

    r = client.post("/auth/change-password",
                    json={"current_password": password, "new_password": "secret456"},
                    headers=auth)
    check("POST /auth/change-password", r.status_code == 200, r.text[:120])

    r = client.post("/auth/fcm-token",
                    json={"token": "APA91bTestToken", "provider": "fcm"}, headers=auth)
    check("POST /auth/fcm-token", r.status_code == 200, r.text[:120])

    print("contacts")
    r = client.post("/contacts", json={"name": "Mom", "phone": "9123456780",
                                       "relation": "Mother"}, headers=auth)
    if not check("POST /contacts", r.status_code == 200, r.text[:120]):
        return
    contact_id = r.json()["id"]

    r = client.patch(f"/contacts/{contact_id}",
                     json={"name": "Mum", "phone": "9123456780", "relation": "Mother"},
                     headers=auth)
    check("PATCH /contacts/{id}", r.status_code == 200 and r.json()["name"] == "Mum", r.text[:120])

    r = client.get("/contacts", headers=auth)
    check("GET /contacts", r.status_code == 200 and len(r.json()) == 1, r.text[:120])

    print("sos")
    r = client.post("/sos/start", json={"lat": 28.61, "lng": 77.21, "trigger_type": "button"},
                    headers=auth)
    if not check("POST /sos/start", r.status_code == 200, r.text[:120]):
        return
    alert = r.json()
    alert_id, track_token = alert["alert_id"], alert["track_token"]

    r = client.post(f"/sos/{alert_id}/location", json={"lat": 28.611, "lng": 77.212}, headers=auth)
    check("POST /sos/{id}/location", r.status_code == 200, r.text[:120])

    time.sleep(0.5)
    r = client.get(f"/sos/{alert_id}", headers=auth)
    body = r.json() if r.status_code == 200 else {}
    check("GET /sos/{id}", r.status_code == 200 and len(body.get("trail", [])) >= 2, r.text[:160])

    r = client.get("/sos/active", headers=auth)
    active = (r.json() or {}).get("active") if r.status_code == 200 else None
    check("GET /sos/active", r.status_code == 200 and bool(active), r.text[:120])
    check("GET /sos/active returns the notified contacts",
          bool(active) and "contacts" in active and "track_link" in active,
          r.text[:160])

    r = client.get("/sos/history", headers=auth)
    check("GET /sos/history", r.status_code == 200 and len(r.json()) >= 1, r.text[:120])

    r = client.get(f"/track/{track_token}/data")
    check("GET /track/{token}/data", r.status_code == 200 and r.json()["name"] == "Smoke Updated",
          r.text[:120])

    r = client.get(f"/track/{track_token}")
    check("GET /track/{token} (html)", r.status_code == 200 and "Suraksha" in r.text,
          r.text[:120])

    print("incidents")
    r = client.post("/incidents", json={"description": "Smoke test report",
                                         "alert_id": alert_id}, headers=auth)
    check("POST /incidents", r.status_code == 200, r.text[:120])
    r = client.get("/incidents", headers=auth)
    check("GET /incidents", r.status_code == 200 and len(r.json()) == 1, r.text[:120])

    # photo evidence (Report screen -> /media/upload)
    png = (b"\x89PNG\r\n\x1a\n"
           b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
           b"\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N"
           b"\x00\x00\x00\x00IEND\xaeB`\x82")
    r = client.post("/media/upload",
                    headers=auth,
                    files={"file": ("evidence.png", png, "image/png")},
                    data={"alert_id": alert_id, "description": "Smoke test photo"})
    check("POST /media/upload", r.status_code == 200 and "url" in r.json(), r.text[:160])

    print("ai")
    r = client.post("/risk/predict", json={"lat": 28.61, "lng": 77.21, "crowd": 0, "light": 0})
    check("POST /risk/predict", r.status_code == 200 and r.json()["risk"] in ("Low", "Medium", "High"),
          r.text[:120])

    r = client.post("/checkins", json={"lat": 28.61, "lng": 77.21, "risk_level": 2, "hour": 23,
                                       "day": 5, "crowd": 0, "light": 0}, headers=auth)
    if r.status_code == 503:
        print("  SKIP  POST /checkins (safety_checkins table not created yet - run schema.sql)")
    else:
        check("POST /checkins", r.status_code == 200, r.text[:160])

    r = client.get("/checkins", headers=auth)
    if r.status_code == 503:
        print("  SKIP  GET /checkins (safety_checkins table not created yet - run schema.sql)")
    else:
        check("GET /checkins", r.status_code == 200, r.text[:160])

    print("nearby")
    r = client.get("/emergency/numbers")
    check("GET /emergency/numbers", r.status_code == 200 and r.json()["numbers"]["all_in_one"] == "112",
          r.text[:120])

    try:
        r = client.get("/nearby", params={"type": "hospital", "lat": 28.61, "lng": 77.21,
                                          "radius": 2000}, timeout=90.0)
        check("GET /nearby (may fail if OSM is busy)", r.status_code == 200, r.text[:160])
    except Exception as e:  # noqa: BLE001
        check("GET /nearby (may fail if OSM is busy)", False, str(e)[:120])

    print("cleanup")
    r = client.post(f"/sos/{alert_id}/resolve", headers=auth)
    check("POST /sos/{id}/resolve", r.status_code == 200, r.text[:120])

    r = client.delete(f"/contacts/{contact_id}", headers=auth)
    check("DELETE /contacts/{id}", r.status_code == 200, r.text[:120])

    print(f"\n{passed} passed, {failed} failed\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main() or 0)
