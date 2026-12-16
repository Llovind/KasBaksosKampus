"""
Temporary Backend Stub (DevOps Infrastructure Verification).
Akan digantikan oleh implementasi penuh dari branch `feat/backend`
sesuai kontrak di docs/PRD_BACKEND.md.
"""

import os
import socket
import sqlite3
from datetime import datetime, timezone
from flask import Flask, jsonify, request

app = Flask(__name__)

DB_PATH = os.environ.get("DB_PATH", "/data/charity.db")
TARGET_AMOUNT = int(os.environ.get("TARGET_AMOUNT", "10000000"))
CONTAINER_ID = socket.gethostname()


def get_conn():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn


def init_db():
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS donations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                donor_name TEXT NOT NULL,
                is_anonymous INTEGER NOT NULL DEFAULT 0,
                nim TEXT DEFAULT '',
                category TEXT NOT NULL,
                amount INTEGER NOT NULL,
                message TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Pending',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS expenses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                category TEXT NOT NULL,
                amount INTEGER NOT NULL,
                recipient TEXT NOT NULL,
                notes TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Diajukan',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


init_db()


@app.after_request
def attach_container_header(response):
    response.headers["X-Handled-By"] = CONTAINER_ID
    return response


@app.route("/health", methods=["GET"])
def health():
    with get_conn() as conn:
        conn.execute("SELECT 1")
    return jsonify(
        {
            "status": "ok",
            "service": "kas-baksos-backend-stub",
            "database": "connected",
            "container_id": CONTAINER_ID,
        }
    ), 200


@app.route("/summary", methods=["GET"])
def summary():
    with get_conn() as conn:
        verified = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM donations WHERE status = 'Terverifikasi'"
        ).fetchone()[0]
        pending = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM donations WHERE status = 'Pending'"
        ).fetchone()[0]
        expenses_active = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status IN ('Diajukan', 'Disalurkan')"
        ).fetchone()[0]
        donor_count = conn.execute("SELECT COUNT(*) FROM donations").fetchone()[0]
        expense_count = conn.execute("SELECT COUNT(*) FROM expenses").fetchone()[0]

    return jsonify(
        {
            "target_amount": TARGET_AMOUNT,
            "total_donations_verified": verified,
            "total_donations_pending": pending,
            "total_expenses_active": expenses_active,
            "available_balance": verified - expenses_active,
            "progress_percentage": round((verified / TARGET_AMOUNT) * 100, 2) if TARGET_AMOUNT else 0,
            "donor_count": donor_count,
            "expense_count": expense_count,
            "container_id": CONTAINER_ID,
        }
    ), 200


@app.route("/donations", methods=["GET", "POST"])
def donations():
    if request.method == "GET":
        with get_conn() as conn:
            rows = conn.execute("SELECT * FROM donations ORDER BY id DESC").fetchall()
        data = [dict(row) for row in rows]
        return jsonify({"data": data, "count": len(data), "container_id": CONTAINER_ID}), 200

    payload = request.get_json(silent=True) or {}
    donor_name = (payload.get("donor_name") or "").strip()
    category = (payload.get("category") or "Baksos Umum").strip()
    amount = payload.get("amount")

    if not donor_name or not isinstance(amount, int) or amount < 1000:
        return jsonify({"error": "donor_name wajib diisi dan amount minimal 1000", "container_id": CONTAINER_ID}), 400

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO donations (donor_name, is_anonymous, nim, category, amount, message, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
            """,
            (
                donor_name,
                1 if payload.get("is_anonymous") else 0,
                (payload.get("nim") or "").strip(),
                category,
                amount,
                (payload.get("message") or "").strip(),
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM donations WHERE id = ?", (cur.lastrowid,)).fetchone()
        conn.commit()

    return jsonify({"message": "Donasi dicatat (stub)", "data": dict(row), "container_id": CONTAINER_ID}), 201


@app.route("/expenses", methods=["GET"])
def expenses():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM expenses ORDER BY id DESC").fetchall()
    data = [dict(row) for row in rows]
    return jsonify({"data": data, "count": len(data), "container_id": CONTAINER_ID}), 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")))
