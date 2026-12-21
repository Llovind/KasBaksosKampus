
import os
import sqlite3
from datetime import datetime, timezone

DB_PATH = os.environ.get("DB_PATH", "/data/charity.db")


def get_conn():
    db_dir = os.path.dirname(DB_PATH)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)

    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def get_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def init_db():
    with get_conn() as conn:
        conn.execute("""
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
        """)

        conn.execute("""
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
        """)

        conn.commit()


def get_available_balance(conn):
    verified = conn.execute("""
        SELECT COALESCE(SUM(amount), 0)
        FROM donations
        WHERE status = 'Terverifikasi'
    """).fetchone()[0]

    active_expenses = conn.execute("""
        SELECT COALESCE(SUM(amount), 0)
        FROM expenses
        WHERE status IN ('Diajukan', 'Disalurkan')
    """).fetchone()[0]

    return verified - active_expenses

def seed_data():
    conn = get_conn()
    try:
        conn.execute("BEGIN IMMEDIATE")
        donation_count = conn.execute(
            "SELECT COUNT(*) FROM donations"
        ).fetchone()[0]

        expense_count = conn.execute(
            "SELECT COUNT(*) FROM expenses"
        ).fetchone()[0]

        # Isi data awal hanya jika kedua tabel masih kosong.
        if donation_count == 0 and expense_count == 0:
            now = get_now()

            donations = [
                ("Orang Baik", 1, "", "Bencana Alam", 500000,
                 "Semoga membantu korban bencana", "Terverifikasi"),
                ("Andi Pratama", 0, "101012300001", "Pendidikan", 250000,
                 "Untuk pendidikan anak-anak", "Terverifikasi"),
                ("Siti Rahma", 0, "101012300002", "Kesehatan", 100000,
                 "Semoga bermanfaat", "Pending"),
            ]

            expenses = [
                ("Bantuan sembako", "Baksos Umum", 200000,
                 "Panti Asuhan Harapan", "Pembelian paket sembako", "Disalurkan"),
                ("Bantuan pendidikan", "Pendidikan", 100000,
                 "SD Harapan Bangsa", "Pembelian alat tulis", "Diajukan"),
            ]

            conn.executemany("""
                INSERT INTO donations (
                    donor_name, is_anonymous, nim, category,
                    amount, message, status, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, [
                (*donation, now, now) for donation in donations
            ])

            conn.executemany("""
                INSERT INTO expenses (
                    title, category, amount, recipient,
                    notes, status, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, [
                (*expense, now, now) for expense in expenses
            ])

        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
