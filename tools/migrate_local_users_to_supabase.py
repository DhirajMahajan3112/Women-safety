"""Copy explicitly selected local user accounts to the configured Supabase DB.

Run without --apply to list masked account candidates only. With --apply, choose
specific rows and confirm before the script writes anything to Supabase.
"""
import argparse
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
LOCAL_DB = ROOT / ".local_db.json"
USER_COLUMNS = (
    "id", "name", "phone", "email", "password_hash", "fcm_token",
    "created_at", "updated_at", "email_verified", "verification_token",
    "verification_expires", "reset_token", "reset_expires", "blood_group",
    "medical_info", "emergency_notes", "address", "profile_photo_url",
    "phone_verified", "otp_hash", "otp_expires", "otp_attempts", "google_id",
    "role",
)


def _masked_phone(phone):
    digits = "".join(ch for ch in str(phone or "") if ch.isdigit())
    return f"***{digits[-4:]}" if digits else "(no phone)"


def _is_test_account(user):
    markers = ("test", "smoke", "contract")
    values = (user.get("name", ""), user.get("email", ""))
    return any(marker in str(value).lower() for value in values for marker in markers)


def _read_local_users():
    if not LOCAL_DB.is_file():
        raise FileNotFoundError(f"Local database not found: {LOCAL_DB}")
    with LOCAL_DB.open(encoding="utf-8") as file:
        data = json.load(file)
    users = data.get("users")
    if not isinstance(users, list):
        raise ValueError("The local database does not contain a users table.")
    return users


def _select_users(users):
    print("Select account numbers to migrate (comma-separated), or press Enter to cancel:")
    for index, user in enumerate(users, start=1):
        marker = " [likely test account]" if _is_test_account(user) else ""
        print(f"  {index}. {_masked_phone(user.get('phone'))}{marker}")
    raw = input("> ").strip()
    if not raw:
        return []

    indexes = []
    for value in raw.split(","):
        try:
            index = int(value.strip())
        except ValueError as exc:
            raise ValueError("Enter account numbers separated by commas.") from exc
        if index < 1 or index > len(users):
            raise ValueError(f"Account number must be between 1 and {len(users)}.")
        if index in indexes:
            raise ValueError("An account number was selected more than once.")
        indexes.append(index)
    return [users[index - 1] for index in indexes]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="allow writing selected account rows to Supabase after confirmation",
    )
    args = parser.parse_args()

    users = _read_local_users()
    if not users:
        print("No local user accounts found.")
        return 0
    if not args.apply:
        print(f"Found {len(users)} local account(s). No data was changed.")
        print("Re-run with --apply to select accounts and confirm migration.")
        return 0

    load_dotenv(ROOT / ".env")
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_KEY", "").strip()
    if (
        not url
        or not key
        or "xxxx" in url.lower()
        or key.lower().startswith(("your-", "your_service", "replace"))
    ):
        raise RuntimeError(
            "Set a real SUPABASE_URL and server-only SUPABASE_KEY in the backend .env first."
        )

    selected = _select_users(users)
    if not selected:
        print("Cancelled; no data was changed.")
        return 0
    if any(not user.get("id") or not user.get("phone") or not user.get("password_hash") for user in selected):
        raise ValueError("Every selected account must have an ID, phone, and password hash.")

    print(f"Selected {len(selected)} account(s); password hashes will be copied as-is.")
    if input("Type MIGRATE to continue: ").strip() != "MIGRATE":
        print("Cancelled; no data was changed.")
        return 0

    db = create_client(url, key)
    phones = [user["phone"] for user in selected]
    existing = db.table("users").select("id,phone").in_("phone", phones).execute().data
    existing_by_phone = {row["phone"]: row["id"] for row in existing}
    conflicts = [
        user for user in selected
        if user["phone"] in existing_by_phone and existing_by_phone[user["phone"]] != user["id"]
    ]
    if conflicts:
        raise ValueError(
            "A selected phone number already belongs to a different Supabase account. "
            "Resolve that conflict before migrating."
        )

    pending = [
        {column: user[column] for column in USER_COLUMNS if column in user}
        for user in selected
        if user["phone"] not in existing_by_phone
    ]
    if not pending:
        print("All selected accounts already exist in Supabase; nothing to copy.")
        return 0

    db.table("users").insert(pending).execute()
    print(f"Migrated {len(pending)} account(s). No passwords or phone numbers were printed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
