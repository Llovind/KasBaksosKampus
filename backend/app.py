import sqlite3
import os
import socket

from flask import Flask, jsonify, request

from db import (
    get_conn,
    get_now,
    get_available_balance,
    init_db,
    seed_data,
)

app = Flask(__name__)

TARGET_AMOUNT = int(os.environ.get("TARGET_AMOUNT", "10000000"))
CONTAINER_ID = socket.gethostname()

CATEGORIES = [
    "Bencana Alam",
    "Pendidikan",
    "Kesehatan",
    "Panti Asuhan",
    "Lingkungan",
    "Baksos Umum",
]

DONATION_STATUSES = ["Pending", "Terverifikasi", "Ditolak"]
EXPENSE_STATUSES = ["Diajukan", "Disalurkan", "Dibatalkan"]

# Siapkan database ketika aplikasi dijalankan.
init_db()
seed_data()


@app.after_request
def attach_container_header(response):
    response.headers["X-Handled-By"] = CONTAINER_ID
    return response


def error_response(message, status_code):
    return jsonify({
        "error": message,
        "container_id": CONTAINER_ID,
    }), status_code


def success_response(data, message="Berhasil", status_code=200):
    return jsonify({
        "message": message,
        "data": data,
        "container_id": CONTAINER_ID,
    }), status_code


@app.route("/health", methods=["GET"])
def health():
    try:
        with get_conn() as conn:
            conn.execute("SELECT 1")

        return jsonify({
            "status": "ok",
            "service": "kas-baksos-backend",
            "database": "connected",
            "container_id": CONTAINER_ID,
        }), 200

    except sqlite3.Error:
        return error_response("Database tidak dapat diakses", 500)

@app.route("/summary", methods=["GET"])
def summary():
    with get_conn() as conn:
        verified = conn.execute("""
            SELECT COALESCE(SUM(amount), 0)
            FROM donations
            WHERE status = 'Terverifikasi'
        """).fetchone()[0]

        pending = conn.execute("""
            SELECT COALESCE(SUM(amount), 0)
            FROM donations
            WHERE status = 'Pending'
        """).fetchone()[0]

        rejected = conn.execute("""
            SELECT COALESCE(SUM(amount), 0)
            FROM donations
            WHERE status = 'Ditolak'
        """).fetchone()[0]

        expenses_active = conn.execute("""
            SELECT COALESCE(SUM(amount), 0)
            FROM expenses
            WHERE status IN ('Diajukan', 'Disalurkan')
        """).fetchone()[0]

        expenses_disbursed = conn.execute("""
            SELECT COALESCE(SUM(amount), 0)
            FROM expenses
            WHERE status = 'Disalurkan'
        """).fetchone()[0]

        donor_count = conn.execute("""
            SELECT COUNT(*)
            FROM donations
            WHERE status = 'Terverifikasi'
        """).fetchone()[0]

        expense_count = conn.execute("""
            SELECT COUNT(*) FROM expenses
        """).fetchone()[0]

        by_category = conn.execute("""
            SELECT category, SUM(amount) AS total
            FROM donations
            WHERE status = 'Terverifikasi'
            GROUP BY category
        """).fetchall()

    available_balance = verified - expenses_active

    progress = (
        round((verified / TARGET_AMOUNT) * 100, 2)
        if TARGET_AMOUNT > 0 else 0
    )

    return jsonify({
        "target_amount": TARGET_AMOUNT,
        "total_donations_verified": verified,
        "total_donations_pending": pending,
        "total_donations_rejected": rejected,
        "total_expenses_active": expenses_active,
        "total_expenses_disbursed": expenses_disbursed,
        "available_balance": available_balance,
        "progress_percentage": progress,
        "donor_count": donor_count,
        "expense_count": expense_count,
        "by_category": [
            dict(row) for row in by_category
        ],
        "categories": CATEGORIES,
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/donations", methods=["GET"])
def get_donations():
    category = request.args.get("category", "").strip()
    status = request.args.get("status", "").strip()
    search = request.args.get("search", "").strip()

    query = "SELECT * FROM donations WHERE 1=1"
    params = []

    if category:
        query += " AND category = ?"
        params.append(category)

    if status:
        query += " AND status = ?"
        params.append(status)

    if search:
        query += """
            AND (
                donor_name LIKE ?
                OR nim LIKE ?
                OR message LIKE ?
            )
        """
        keyword = f"%{search}%"
        params.extend([keyword, keyword, keyword])

    query += " ORDER BY id DESC"

    with get_conn() as conn:
        rows = conn.execute(query, params).fetchall()

    data = []

    for row in rows:
        donation = dict(row)

        donation["display_name"] = (
            "Orang Baik"
            if donation["is_anonymous"]
            else donation["donor_name"]
        )

        data.append(donation)

    return jsonify({
        "data": data,
        "count": len(data),
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/donations/<int:donation_id>", methods=["GET"])
def get_donation(donation_id):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

    if row is None:
        return error_response("Data donasi tidak ditemukan", 404)

    donation = dict(row)

    donation["display_name"] = (
        "Orang Baik"
        if donation["is_anonymous"]
        else donation["donor_name"]
    )

    return jsonify({
        "data": donation,
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/donations", methods=["POST"])
def create_donation():
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    is_anonymous = payload.get("is_anonymous", False)

    if not isinstance(is_anonymous, bool):
        return error_response("is_anonymous harus berupa true atau false", 400)

    donor_name = payload.get("donor_name", "")

    if not isinstance(donor_name, str):
        return error_response("Nama donatur harus berupa teks", 400)

    donor_name = donor_name.strip()

    if is_anonymous and not donor_name:
        donor_name = "Orang Baik"

    if not donor_name:
        return error_response("Nama donatur wajib diisi", 400)

    category = payload.get("category", "Baksos Umum")

    if not isinstance(category, str) or category not in CATEGORIES:
        return error_response("Kategori donasi tidak valid", 400)

    amount = payload.get("amount")

    if isinstance(amount, bool) or not isinstance(amount, int) or amount < 1000:
        return error_response("Nominal donasi minimal Rp1.000", 400)

    nim = payload.get("nim", "")
    message = payload.get("message", "")

    if not isinstance(nim, str) or not isinstance(message, str):
        return error_response("Format NIM atau pesan tidak valid", 400)

    now = get_now()

    with get_conn() as conn:
        cursor = conn.execute("""
            INSERT INTO donations (
                donor_name, is_anonymous, nim, category,
                amount, message, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
        """, (
            donor_name,
            1 if is_anonymous else 0,
            nim.strip(),
            category,
            amount,
            message.strip(),
            now,
            now,
        ))

        row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (cursor.lastrowid,)
        ).fetchone()

        conn.commit()

    donation = dict(row)
    donation["display_name"] = (
        "Orang Baik" if donation["is_anonymous"]
        else donation["donor_name"]
    )

    return success_response(
        donation,
        "Donasi berhasil ditambahkan",
        201
    )

@app.route("/donations/<int:donation_id>", methods=["PUT"])
def update_donation(donation_id):
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    is_anonymous = payload.get("is_anonymous", False)

    if not isinstance(is_anonymous, bool):
        return error_response("Status anonim tidak valid", 400)

    donor_name = payload.get("donor_name") or ""
    if not isinstance(donor_name, str):
        return error_response("Nama donatur tidak valid", 400)

    donor_name = donor_name.strip()

    if is_anonymous and not donor_name:
        donor_name = "Orang Baik"

    if not donor_name:
        return error_response("Nama donatur wajib diisi", 400)

    category = payload.get("category")

    if not isinstance(category, str) or category not in CATEGORIES:
        return error_response("Kategori donasi tidak valid", 400)

    amount = payload.get("amount")

    if isinstance(amount, bool) or not isinstance(amount, int) or amount < 1000:
        return error_response("Nominal donasi minimal Rp1.000", 400)

    nim = payload.get("nim", "")
    message = payload.get("message", "")

    if not isinstance(nim, str) or not isinstance(message, str):
        return error_response("Format NIM atau pesan tidak valid", 400)

    now = get_now()

    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

        if row is None:
            return error_response("Data donasi tidak ditemukan", 404)

        if row["status"] == "Terverifikasi":
            new_balance = (
                get_available_balance(conn)
                - row["amount"]
                + amount
            )

            if new_balance < 0:
                return error_response(
                    "Perubahan nominal menyebabkan saldo menjadi negatif",
                    400
                )

        conn.execute("""
            UPDATE donations
            SET donor_name = ?,
                is_anonymous = ?,
                nim = ?,
                category = ?,
                amount = ?,
                message = ?,
                updated_at = ?
            WHERE id = ?
        """, (
            donor_name,
            1 if is_anonymous else 0,
            nim.strip(),
            category,
            amount,
            message.strip(),
            now,
            donation_id,
        ))

        updated_row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

        conn.commit()

    donation = dict(updated_row)
    donation["display_name"] = (
        "Orang Baik"
        if donation["is_anonymous"]
        else donation["donor_name"]
    )

    return success_response(
        donation,
        "Data donasi berhasil diperbarui"
    )

@app.route("/donations/<int:donation_id>/status", methods=["PATCH"])
def update_donation_status(donation_id):
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    new_status = payload.get("status")

    if not isinstance(new_status, str):
        return error_response("Status donasi harus berupa teks", 400)

    if new_status not in ["Terverifikasi", "Ditolak"]:
        return error_response("Status donasi tidak valid", 400)

    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

        if row is None:
            return error_response("Data donasi tidak ditemukan", 404)

        if row["status"] == "Ditolak":
            return error_response(
                "Donasi yang sudah ditolak tidak dapat diubah",
                400
            )
        if row["status"] == "Terverifikasi" and new_status == "Ditolak":
            available_balance = get_available_balance(conn)

            if available_balance - row["amount"] < 0:
                return error_response(
                    "Donasi tidak dapat ditolak karena menyebabkan saldo negatif",
                    400
                )

        if new_status == "Terverifikasi":
            verified_without_current = conn.execute("""
                SELECT COALESCE(SUM(amount), 0)
                FROM donations
                WHERE status = 'Terverifikasi' AND id != ?
            """, (donation_id,)).fetchone()[0]

            active_expenses = conn.execute("""
                SELECT COALESCE(SUM(amount), 0)
                FROM expenses
                WHERE status IN ('Diajukan', 'Disalurkan')
            """).fetchone()[0]

            if verified_without_current + row["amount"] - active_expenses < 0:
                return error_response(
                    "Saldo tidak mencukupi untuk memverifikasi donasi",
                    400
                )

        conn.execute("""
            UPDATE donations
            SET status = ?, updated_at = ?
            WHERE id = ?
        """, (new_status, get_now(), donation_id))

        updated_row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

        conn.commit()

    donation = dict(updated_row)
    donation["display_name"] = (
        "Orang Baik"
        if donation["is_anonymous"]
        else donation["donor_name"]
    )

    return success_response(
        donation,
        "Status donasi berhasil diperbarui"
    )

@app.route("/donations/<int:donation_id>", methods=["DELETE"])
def delete_donation(donation_id):
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute(
            "SELECT * FROM donations WHERE id = ?",
            (donation_id,)
        ).fetchone()

        if row is None:
            return error_response("Data donasi tidak ditemukan", 404)

        if row["status"] == "Terverifikasi":
            available_balance = get_available_balance(conn)

            if available_balance - row["amount"] < 0:
                return error_response(
                    "Donasi tidak dapat dihapus karena menyebabkan saldo negatif",
                    400
                )

        conn.execute(
            "DELETE FROM donations WHERE id = ?",
            (donation_id,)
        )

        conn.commit()

    return jsonify({
        "message": "Data donasi berhasil dihapus",
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/expenses", methods=["GET"])
def get_expenses():
    category = request.args.get("category", "").strip()
    status = request.args.get("status", "").strip()
    search = request.args.get("search", "").strip()

    query = "SELECT * FROM expenses WHERE 1=1"
    params = []

    if category:
        query += " AND category = ?"
        params.append(category)

    if status:
        query += " AND status = ?"
        params.append(status)

    if search:
        query += """
            AND (
                title LIKE ?
                OR recipient LIKE ?
                OR notes LIKE ?
            )
        """
        keyword = f"%{search}%"
        params.extend([keyword, keyword, keyword])

    query += " ORDER BY id DESC"

    with get_conn() as conn:
        rows = conn.execute(query, params).fetchall()

    data = [dict(row) for row in rows]

    return jsonify({
        "data": data,
        "count": len(data),
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/expenses/<int:expense_id>", methods=["GET"])
def get_expense(expense_id):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

    if row is None:
        return error_response("Data pengeluaran tidak ditemukan", 404)

    return jsonify({
        "data": dict(row),
        "container_id": CONTAINER_ID,
    }), 200

@app.route("/expenses", methods=["POST"])
def create_expense():
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    title = payload.get("title", "")
    recipient = payload.get("recipient", "")
    notes = payload.get("notes", "")
    category = payload.get("category")

    if not isinstance(title, str) or not title.strip():
        return error_response("Judul pengeluaran wajib diisi", 400)

    if not isinstance(recipient, str) or not recipient.strip():
        return error_response("Penerima pengeluaran wajib diisi", 400)

    if not isinstance(notes, str):
        return error_response("Format catatan tidak valid", 400)

    if not isinstance(category, str) or category not in CATEGORIES:
        return error_response("Kategori pengeluaran tidak valid", 400)

    amount = payload.get("amount")

    if isinstance(amount, bool) or not isinstance(amount, int) or amount < 1000:
        return error_response("Nominal pengeluaran minimal Rp1.000", 400)

    now = get_now()

    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        available_balance = get_available_balance(conn)

        if amount > available_balance:
            return error_response(
                "Saldo tidak mencukupi untuk pengeluaran ini",
                400
            )

        cursor = conn.execute("""
            INSERT INTO expenses (
                title, category, amount, recipient,
                notes, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, 'Diajukan', ?, ?)
        """, (
            title.strip(),
            category,
            amount,
            recipient.strip(),
            notes.strip(),
            now,
            now,
        ))

        row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (cursor.lastrowid,)
        ).fetchone()

        conn.commit()

    return success_response(
        dict(row),
        "Pengeluaran berhasil diajukan",
        201
    )

@app.route("/expenses/<int:expense_id>", methods=["PUT"])
def update_expense(expense_id):
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    title = payload.get("title", "")
    recipient = payload.get("recipient", "")
    notes = payload.get("notes", "")
    category = payload.get("category")
    amount = payload.get("amount")

    if not isinstance(title, str) or not title.strip():
        return error_response("Judul pengeluaran wajib diisi", 400)

    if not isinstance(recipient, str) or not recipient.strip():
        return error_response("Penerima pengeluaran wajib diisi", 400)

    if not isinstance(notes, str):
        return error_response("Format catatan tidak valid", 400)

    if not isinstance(category, str) or category not in CATEGORIES:
        return error_response("Kategori pengeluaran tidak valid", 400)

    if isinstance(amount, bool) or not isinstance(amount, int) or amount < 1000:
        return error_response("Nominal pengeluaran minimal Rp1.000", 400)

    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

        if row is None:
            return error_response("Data pengeluaran tidak ditemukan", 404)

        if row["status"] == "Dibatalkan":
            return error_response(
                "Pengeluaran yang sudah dibatalkan tidak dapat diedit",
                400
            )

        if row["status"] in ["Diajukan", "Disalurkan"]:
            available_balance = (
                get_available_balance(conn)
                + row["amount"]
                - amount
            )

            if available_balance < 0:
                return error_response(
                    "Saldo tidak mencukupi untuk perubahan pengeluaran",
                    400
                )

        conn.execute("""
            UPDATE expenses
            SET title = ?,
                category = ?,
                amount = ?,
                recipient = ?,
                notes = ?,
                updated_at = ?
            WHERE id = ?
        """, (
            title.strip(),
            category,
            amount,
            recipient.strip(),
            notes.strip(),
            get_now(),
            expense_id,
        ))

        updated_row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

        conn.commit()

    return success_response(
        dict(updated_row),
        "Data pengeluaran berhasil diperbarui"
    )

@app.route("/expenses/<int:expense_id>/status", methods=["PATCH"])
def update_expense_status(expense_id):
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error_response("Format data JSON tidak valid", 400)

    new_status = payload.get("status")

    if not isinstance(new_status, str):
        return error_response("Status pengeluaran harus berupa teks", 400)

    if new_status not in ["Disalurkan", "Dibatalkan"]:
        return error_response("Status pengeluaran tidak valid", 400)

    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

        if row is None:
            return error_response("Data pengeluaran tidak ditemukan", 404)

        if row["status"] != "Diajukan":
            return error_response(
                "Status pengeluaran ini tidak dapat diubah lagi",
                400
            )

        conn.execute("""
            UPDATE expenses
            SET status = ?, updated_at = ?
            WHERE id = ?
        """, (new_status, get_now(), expense_id))

        updated_row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

        conn.commit()

    return success_response(
        dict(updated_row),
        "Status pengeluaran berhasil diperbarui"
    )

@app.route("/expenses/<int:expense_id>", methods=["DELETE"])
def delete_expense(expense_id):
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute(
            "SELECT * FROM expenses WHERE id = ?",
            (expense_id,)
        ).fetchone()

        if row is None:
            return error_response(
                "Data pengeluaran tidak ditemukan",
                404
            )

        conn.execute(
            "DELETE FROM expenses WHERE id = ?",
            (expense_id,)
        )

        conn.commit()

    return jsonify({
        "message": "Data pengeluaran berhasil dihapus",
        "container_id": CONTAINER_ID,
    }), 200
