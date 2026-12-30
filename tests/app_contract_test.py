"""
Checks that the live API answers with exactly the field names the mobile app
reads.  The mobile app is written against these names, so a rename on the
server would silently break a screen.

Usage:
    python tests/app_contract_test.py [base_url]
"""
import random
import sys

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


def has_fields(obj, fields):
    missing = [f for f in fields if f not in obj]
    return (not missing), f"missing={missing} got={sorted(obj.keys()) if isinstance(obj, dict) else obj}"


def main():
    client = httpx.Client(base_url=BASE, timeout=30.0)
    phone = "8" + str(random.randint(100000000, 999999999))

    print(f"\nChecking the app contract against {BASE}\n")

    # --- AlertContext.startSOS -> sosApi.start ------------------------------
    r = client.post("/auth/register", json={"name": "Contract", "phone": phone,
                                            "password": "secret123"})
    if r.status_code != 200:
        print("  FAIL  could not register:", r.text[:200])
        return 1
    token = r.json()["token"]
    auth = {"Authorization": f"Bearer {token}"}

    r = client.post("/auth/login", json={"identifier": phone, "password": "secret123"})
    check("POST /auth/login with identifier -> SignInScreen",
          r.status_code == 200 and "token" in r.json() and "user" in r.json(), r.text[:160])

    client.post("/contacts", json={"name": "Mom", "phone": "9123456780",
                                   "relation": "Mother"}, headers=auth)

    r = client.post("/sos/start", json={"lat": 28.61, "lng": 77.21, "trigger_type": "button"},
                    headers=auth)
    alert = r.json()
    ok, detail = has_fields(alert, ["alert_id", "track_token", "track_link", "contacts", "notify"])
    check("POST /sos/start -> AlertContext.startSOS", r.status_code == 200 and ok, detail)
    if isinstance(alert.get("notify"), dict):
        ok, detail = has_fields(alert["notify"], ["sms_sent", "sms_total", "push_sent",
                                                  "push_total", "sms_configured"])
        check("notify -> ActiveAlertScreen honest delivery banner", ok, detail)
    ok, detail = has_fields(alert["contacts"][0], ["name", "phone"])
    check("contacts[] -> ActiveAlertScreen contact rows", ok, detail)

    # --- AlertContext restore -> sosApi.active ------------------------------
    r = client.get("/sos/active", headers=auth)
    active = (r.json() or {}).get("active") or {}
    ok, detail = has_fields(active, ["id", "track_token", "track_link", "contacts",
                                     "trigger_type", "started_at", "lat", "lng"])
    check("GET /sos/active -> AlertContext restore", r.status_code == 200 and ok, detail)

    # --- ActiveAlertScreen / AlertDetailScreen -> sosApi.detail -------------
    r = client.get(f"/sos/{alert['alert_id']}", headers=auth)
    detail_body = r.json()
    ok, detail = has_fields(detail_body, ["id", "status", "trigger_type", "started_at",
                                           "ended_at", "lat", "lng", "track_link", "trail"])
    check("GET /sos/{id} -> ActiveAlertScreen + AlertDetailScreen",
          r.status_code == 200 and ok, detail)
    trail = detail_body.get("trail") or []
    ok, detail = has_fields(trail[0], ["lat", "lng", "ts"]) if trail else (False, "no trail")
    check("trail[] -> map polyline points", ok, detail)

    # --- HistoryScreen -> sosApi.history ------------------------------------
    r = client.get("/sos/history", headers=auth)
    history = r.json()
    ok, detail = has_fields(history[0], ["id", "status", "trigger_type", "started_at", "ended_at"]) \
        if history else (False, "no history")
    check("GET /sos/history -> HistoryScreen alert cards", ok, detail)

    # --- HistoryScreen -> incidentsApi.list ---------------------------------
    client.post("/incidents", json={"description": "contract report",
                                    "alert_id": alert["alert_id"]}, headers=auth)
    r = client.get("/incidents", headers=auth)
    incidents = r.json()
    ok, detail = has_fields(incidents[0], ["id", "created_at", "description", "media_type", "url"]) \
        if incidents else (False, "no incidents")
    check("GET /incidents -> HistoryScreen report cards", ok, detail)

    # --- HomeScreen / SafetyCheckScreen -> riskApi.predict ------------------
    r = client.post("/risk/predict", json={"lat": 28.61, "lng": 77.21, "crowd": 1, "light": 1})
    risk = r.json()
    ok, detail = has_fields(risk, ["risk", "level", "hour", "day", "model"])
    check("POST /risk/predict -> HomeScreen + SafetyCheckScreen",
          r.status_code == 200 and ok, detail)
    check("risk level is 0/1/2 (SafetyCheckScreen -> logCheckin)",
          risk.get("level") in (0, 1, 2), f"level={risk.get('level')}")

    # --- NearbyScreen -> nearbyApi.search -----------------------------------
    r = client.get("/nearby", params={"type": "police", "lat": 28.61, "lng": 77.21,
                                      "radius": 3000}, timeout=90.0)
    nearby = r.json()
    ok, detail = has_fields(nearby, ["type", "count", "places", "emergency_numbers"])
    check("GET /nearby -> NearbyScreen", r.status_code == 200 and ok, detail)
    if r.status_code == 200:
        ok, detail = has_fields(nearby, ["source", "verified"])
        check("nearby source/verified badges -> NearbyScreen", ok, detail)
    if nearby.get("places"):
        ok, detail = has_fields(nearby["places"][0], ["name", "lat", "lng", "address",
                                                       "phone", "distance_m"])
        check("places[] -> NearbyScreen list rows + map markers", ok, detail)

    # --- SafeRouteScreen -> routeApi.safe / routeApi.geocode ---------------
    r = client.get("/route/safe", params={"origin_lat": 28.61, "origin_lng": 77.21,
                                          "dest_lat": 28.62, "dest_lng": 77.22,
                                          "mode": "walking"}, timeout=60.0)
    route_body = r.json() if r.status_code == 200 else {}
    ok, detail = has_fields(route_body, ["provider", "routes"])
    check("GET /route/safe -> SafeRouteScreen", r.status_code == 200 and ok, detail)
    if route_body.get("routes"):
        ok, detail = has_fields(route_body["routes"][0],
                                ["points", "polyline", "distance", "duration",
                                 "risk_score", "risk_label", "estimated", "safest"])
        check("routes[] -> SafeRouteScreen cards + Polyline", ok, detail)

    r = client.get("/geocode", params={"q": "28.6100, 77.2300"}, timeout=15.0)
    ok, detail = has_fields((r.json().get("results") or [{}])[0], ["name", "display_name", "lat", "lng"])
    check("GET /geocode -> SafeRouteScreen place search", r.status_code == 200 and ok, detail)

    # --- HelpScreen -> nearbyApi.helplines ----------------------------------
    r = client.get("/emergency/numbers")
    ok, detail = has_fields(r.json(), ["numbers"])
    check("GET /emergency/numbers -> HelpScreen", r.status_code == 200 and ok, detail)

    # --- ProfileScreen -> authApi.me ----------------------------------------
    r = client.get("/auth/me", headers=auth)
    ok, detail = has_fields(r.json(), ["id", "name", "phone", "email"])
    check("GET /auth/me -> ProfileScreen", r.status_code == 200 and ok, detail)

    # --- ProfileScreen -> authApi.saveFcmToken ------------------------------
    r = client.post("/auth/fcm-token", json={"token": "APA91bTest", "provider": "fcm"},
                    headers=auth)
    check("POST /auth/fcm-token -> ProfileScreen push registration",
          r.status_code == 200, r.text[:160])

    # --- ContactsScreen -> contactsApi.list ---------------------------------
    r = client.get("/contacts", headers=auth)
    contacts = r.json()
    ok, detail = has_fields(contacts[0], ["id", "name", "phone", "relation"]) \
        if contacts else (False, "no contacts")
    check("GET /contacts -> ContactsScreen", ok, detail)

    # --- AlertContext.resolveSOS -> sosApi.resolve --------------------------
    r = client.post(f"/sos/{alert['alert_id']}/resolve", headers=auth)
    res_body = r.json() if r.status_code == 200 else {}
    ok, detail = has_fields(res_body, ["ok", "notify"])
    check("POST /sos/{id}/resolve -> resolveSOS notify summary", r.status_code == 200 and ok, detail)
    if isinstance(res_body.get("notify"), dict):
        ok, detail = has_fields(res_body["notify"], ["sms_sent", "push_sent"])
        check("resolve notify counts -> safety toast", ok, detail)

    print(f"\n{passed} passed, {failed} failed\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main() or 0)
