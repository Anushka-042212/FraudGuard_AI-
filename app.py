import json
import sqlite3
import csv
import io
from datetime import datetime

import os

import pandas as pd
from flask import Flask, request, jsonify, Response, send_from_directory
from flask_cors import CORS
from openai import OpenAI

# ── Groq API key ──
GROQ_API_KEY = "PASTE_YOUR_GROQ_API_KEY_HERE"

DB_PATH = "fraudguard.db"

STATIC_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="")
CORS(app)

# ─────────────────────────────────────────────────────────
# Database Initialization
# ─────────────────────────────────────────────────────────

def get_db():
    """Get a database connection with row_factory for dict-like access."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    """Create tables if they do not already exist."""
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS analysis_sessions (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            filename        TEXT    NOT NULL,
            total_transactions INTEGER DEFAULT 0,
            normal_count    INTEGER DEFAULT 0,
            light_count     INTEGER DEFAULT 0,
            medium_count    INTEGER DEFAULT 0,
            high_count      INTEGER DEFAULT 0,
            status          TEXT    DEFAULT 'running',
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS transaction_results (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id      INTEGER NOT NULL,
            transaction_id  TEXT,
            amount          TEXT,
            location        TEXT,
            risk_level      TEXT,
            reason          TEXT,
            user_action     TEXT    DEFAULT 'N/A',
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES analysis_sessions(id)
        )
    """)

    conn.commit()
    conn.close()
    print("Database initialized successfully.")


# ─────────────────────────────────────────────────────────
# AI Analysis (Groq)
# ─────────────────────────────────────────────────────────

SYSTEM_PROMPT = (
    "You are an expert fraud detection analyst. You will be given transaction data "
    "and must analyze each transaction for fraud risk.\n\n"
    "For each transaction, evaluate:\n"
    "- Unusually high amounts compared to typical spending\n"
    "- Impossible or suspicious location jumps\n"
    "- Rapid repeated transactions\n"
    "- Unusual merchant categories or patterns\n"
    "- Time-of-day anomalies\n\n"
    "Assign a risk category to each transaction:\n"
    "- Normal: No suspicious indicators\n"
    "- Light: Minor anomalies worth noting\n"
    "- Medium: Multiple suspicious indicators requiring review\n"
    "- High: Strong fraud indicators, should be blocked\n\n"
    "You must return EXACTLY AND ONLY a valid JSON array of objects. "
    "Do not include markdown formatting or any other text.\n"
    "Each object MUST have these keys: "
    "\"Transaction_ID\", \"Amount\", \"Location\", \"Risk_Level\", \"Reason\"\n\n"
    "Example output:\n"
    '[{"Transaction_ID": "T1", "Amount": "100.00", "Location": "NY", '
    '"Risk_Level": "Normal", "Reason": "Standard purchase amount and location"}]'
)


def extract_json_from_text(text):
    """Extract a JSON array from a string."""
    try:
        start = text.find("[")
        end = text.rfind("]")
        if start != -1 and end != -1 and end > start:
            return json.loads(text[start:end + 1])
        return []
    except Exception as err:
        print(f"Failed to extract JSON: {err}")
        return []


def analyze_with_groq(api_key, data):
    """Send transaction data to Groq and return parsed results."""
    client = OpenAI(
        api_key=api_key,
        base_url="https://api.groq.com/openai/v1",
    )

    response = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    "Analyze the following transactions for fraud:\n\n"
                    + json.dumps(data, indent=2)
                ),
            },
        ],
        temperature=0.3,
    )

    result_text = response.choices[0].message.content
    print("Groq raw output:", result_text)
    return extract_json_from_text(result_text)


# ─────────────────────────────────────────────────────────
# Session API Endpoints
# ─────────────────────────────────────────────────────────

@app.route("/api/session/start", methods=["POST"])
def session_start():
    """Create a new analysis session and return its ID."""
    data = request.json or {}
    filename = data.get("filename", "unknown.csv")
    total = data.get("total_transactions", 0)

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO analysis_sessions (filename, total_transactions) VALUES (?, ?)",
        (filename, total),
    )
    conn.commit()
    session_id = cursor.lastrowid
    conn.close()

    print(f"Session {session_id} started for file: {filename}")
    return jsonify({"success": True, "session_id": session_id})


@app.route("/api/session/<int:session_id>/complete", methods=["POST"])
def session_complete(session_id):
    """Finalize a session — calculate summary counts from stored results."""
    conn = get_db()
    cursor = conn.cursor()

    # Count results per risk level for this session
    cursor.execute("""
        SELECT
            COUNT(*)                                                           AS total,
            SUM(CASE WHEN LOWER(risk_level) = 'normal' THEN 1 ELSE 0 END)     AS normal_count,
            SUM(CASE WHEN LOWER(risk_level) = 'light'  THEN 1 ELSE 0 END)     AS light_count,
            SUM(CASE WHEN LOWER(risk_level) = 'medium' THEN 1 ELSE 0 END)     AS medium_count,
            SUM(CASE WHEN LOWER(risk_level) = 'high'   THEN 1 ELSE 0 END)     AS high_count
        FROM transaction_results
        WHERE session_id = ?
    """, (session_id,))

    row = cursor.fetchone()

    cursor.execute("""
        UPDATE analysis_sessions
        SET total_transactions = ?,
            normal_count       = ?,
            light_count        = ?,
            medium_count       = ?,
            high_count         = ?,
            status             = 'completed'
        WHERE id = ?
    """, (
        row["total"], row["normal_count"], row["light_count"],
        row["medium_count"], row["high_count"], session_id,
    ))

    conn.commit()
    conn.close()

    print(f"Session {session_id} completed.")
    return jsonify({"success": True, "message": f"Session {session_id} finalized."})


# ─────────────────────────────────────────────────────────
# File Parsing API Endpoint
# ─────────────────────────────────────────────────────────

@app.route("/api/parse_file", methods=["POST"])
def parse_file():
    """Parse an uploaded CSV or Excel file and return rows as JSON."""
    if "file" not in request.files:
        return jsonify({"success": False, "error": "No file uploaded."}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"success": False, "error": "No selected file."}), 400

    try:
        filename = file.filename.lower()
        if filename.endswith(".xlsx") or filename.endswith(".xls"):
            df = pd.read_excel(file)
        else:
            df = pd.read_csv(file)

        # Limit to 20 rows
        data = df.head(20).to_dict(orient="records")
        return jsonify({"success": True, "data": data, "total_rows": len(df)})

    except Exception as err:
        print(f"Error parsing file: {err}")
        return jsonify({"success": False, "error": str(err)}), 500


# ─────────────────────────────────────────────────────────
# Analysis API Endpoints
# ─────────────────────────────────────────────────────────

@app.route("/api/analyze", methods=["POST"])
def analyze():
    print("Received request to /api/analyze")

    if "file" not in request.files:
        return jsonify({"success": False, "error": "No file uploaded."}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"success": False, "error": "No selected file."}), 400

    if not GROQ_API_KEY:
        try:
            df = pd.read_csv(file)
            preview = df.head(20).to_dict(orient="records")
            return jsonify({
                "success": True,
                "mode": "waiting_for_api_key",
                "message": "AI analysis disabled. Set GROQ_API_KEY in app.py.",
                "preview_data": preview,
            })
        except Exception as err:
            return jsonify({"success": False, "error": str(err)}), 500

    try:
        df = pd.read_csv(file)
        data = df.head(20).to_dict(orient="records")
        parsed = analyze_with_groq(GROQ_API_KEY, data)

        if not parsed:
            parsed = [{
                "Transaction_ID": "N/A",
                "Amount": "N/A",
                "Location": "N/A",
                "Risk_Level": "Unknown",
                "Reason": "Could not parse AI output.",
            }]

        return jsonify({"success": True, "data": parsed})

    except Exception as err:
        print(f"Error during analysis: {err}")
        return jsonify({"success": False, "error": str(err)}), 500


@app.route("/api/analyze_single", methods=["POST"])
def analyze_single():
    print("Received request to /api/analyze_single")

    if not GROQ_API_KEY:
        return jsonify({"success": False, "error": "AI analysis disabled. Set GROQ_API_KEY in app.py."}), 400

    req_data = request.json
    if not req_data or "transaction" not in req_data:
        return jsonify({"success": False, "error": "No transaction data provided."}), 400

    txn = req_data["transaction"]
    session_id = req_data.get("session_id")

    try:
        parsed = analyze_with_groq(GROQ_API_KEY, [txn])

        if not parsed:
            parsed = [{
                "Transaction_ID": txn.get("Transaction_ID", "N/A"),
                "Amount": txn.get("Amount", "N/A"),
                "Location": txn.get("Location", "N/A"),
                "Risk_Level": "Normal",
                "Reason": "Could not parse AI output.",
            }]

        # Save to database if session_id is provided
        if session_id:
            result = parsed[0]
            conn = get_db()
            conn.execute(
                """INSERT INTO transaction_results
                   (session_id, transaction_id, amount, location, risk_level, reason)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (
                    session_id,
                    result.get("Transaction_ID", "N/A"),
                    result.get("Amount", "N/A"),
                    result.get("Location", "N/A"),
                    result.get("Risk_Level", "Normal"),
                    result.get("Reason", ""),
                ),
            )
            conn.commit()
            conn.close()

        return jsonify({"success": True, "data": parsed})

    except Exception as err:
        print(f"Error during analysis: {err}")
        return jsonify({"success": False, "error": str(err)}), 500


@app.route("/api/update_action", methods=["POST"])
def update_action():
    """Update the user_action for a transaction after user allows/rejects/blocks."""
    req_data = request.json or {}
    session_id = req_data.get("session_id")
    transaction_id = req_data.get("transaction_id")
    action = req_data.get("action", "N/A")

    if not session_id or not transaction_id:
        return jsonify({"success": False, "error": "Missing session_id or transaction_id."}), 400

    conn = get_db()
    conn.execute(
        """UPDATE transaction_results
           SET user_action = ?
           WHERE session_id = ? AND transaction_id = ?""",
        (action, session_id, transaction_id),
    )
    conn.commit()
    conn.close()

    return jsonify({"success": True})


# ─────────────────────────────────────────────────────────
# History API Endpoints
# ─────────────────────────────────────────────────────────

@app.route("/api/history", methods=["GET"])
def get_history():
    """Return all past analysis sessions."""
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM analysis_sessions ORDER BY created_at DESC"
    ).fetchall()
    conn.close()

    sessions = [dict(row) for row in rows]
    return jsonify({"success": True, "sessions": sessions})


@app.route("/api/history/<int:session_id>", methods=["GET"])
def get_session_detail(session_id):
    """Return all transaction results for a specific session."""
    conn = get_db()

    session = conn.execute(
        "SELECT * FROM analysis_sessions WHERE id = ?", (session_id,)
    ).fetchone()

    if not session:
        conn.close()
        return jsonify({"success": False, "error": "Session not found."}), 404

    transactions = conn.execute(
        "SELECT * FROM transaction_results WHERE session_id = ? ORDER BY id",
        (session_id,),
    ).fetchall()
    conn.close()

    return jsonify({
        "success": True,
        "session": dict(session),
        "transactions": [dict(t) for t in transactions],
    })


# ─────────────────────────────────────────────────────────
# Stats API Endpoint
# ─────────────────────────────────────────────────────────

@app.route("/api/stats", methods=["GET"])
def get_stats():
    """Return aggregate statistics across all sessions."""
    conn = get_db()

    # Overall counts
    row = conn.execute("""
        SELECT
            COUNT(*)                                                           AS total,
            SUM(CASE WHEN LOWER(risk_level) = 'normal' THEN 1 ELSE 0 END)     AS normal,
            SUM(CASE WHEN LOWER(risk_level) = 'light'  THEN 1 ELSE 0 END)     AS light,
            SUM(CASE WHEN LOWER(risk_level) = 'medium' THEN 1 ELSE 0 END)     AS medium,
            SUM(CASE WHEN LOWER(risk_level) = 'high'   THEN 1 ELSE 0 END)     AS high
        FROM transaction_results
    """).fetchone()

    total = row["total"] or 0
    normal = row["normal"] or 0
    light = row["light"] or 0
    medium = row["medium"] or 0
    high = row["high"] or 0

    approval_rate = round(((normal + light) / total) * 100, 1) if total > 0 else 0
    block_rate = round((high / total) * 100, 1) if total > 0 else 0
    manual_reviews = medium + light  # Light + Medium both need user action

    # Top risk reasons (most common)
    risk_factors = conn.execute("""
        SELECT reason, risk_level, COUNT(*) as count
        FROM transaction_results
        WHERE LOWER(risk_level) IN ('medium', 'high')
        GROUP BY reason
        ORDER BY count DESC
        LIMIT 5
    """).fetchall()

    # Total sessions
    session_count = conn.execute(
        "SELECT COUNT(*) as cnt FROM analysis_sessions"
    ).fetchone()["cnt"]

    conn.close()

    return jsonify({
        "success": True,
        "stats": {
            "total_analyzed": total,
            "normal": normal,
            "light": light,
            "medium": medium,
            "high": high,
            "approval_rate": approval_rate,
            "block_rate": block_rate,
            "manual_reviews": manual_reviews,
            "total_sessions": session_count,
        },
        "top_risk_factors": [dict(r) for r in risk_factors],
    })


# ─────────────────────────────────────────────────────────
# Reports API Endpoints
# ─────────────────────────────────────────────────────────

@app.route("/api/reports", methods=["GET"])
def get_reports():
    """Return all sessions formatted as report entries."""
    conn = get_db()
    rows = conn.execute(
        """SELECT id, filename, total_transactions, normal_count,
                  light_count, medium_count, high_count, status, created_at
           FROM analysis_sessions
           ORDER BY created_at DESC"""
    ).fetchall()
    conn.close()

    reports = []
    for row in rows:
        r = dict(row)
        r["report_name"] = f"Fraud Analysis — {r['filename']}"
        r["type"] = "Full Analysis"
        r["format"] = "CSV"
        reports.append(r)

    return jsonify({"success": True, "reports": reports})


@app.route("/api/reports/<int:session_id>/download", methods=["GET"])
def download_report(session_id):
    """Generate and return a CSV report for a specific session."""
    conn = get_db()

    session = conn.execute(
        "SELECT * FROM analysis_sessions WHERE id = ?", (session_id,)
    ).fetchone()

    if not session:
        conn.close()
        return jsonify({"success": False, "error": "Session not found."}), 404

    transactions = conn.execute(
        "SELECT transaction_id, amount, location, risk_level, reason, user_action, created_at "
        "FROM transaction_results WHERE session_id = ? ORDER BY id",
        (session_id,),
    ).fetchall()
    conn.close()

    # Build CSV in memory
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Transaction ID", "Amount", "Location", "Risk Level",
        "Reason", "User Action", "Analyzed At",
    ])
    for t in transactions:
        writer.writerow([
            t["transaction_id"], t["amount"], t["location"],
            t["risk_level"], t["reason"], t["user_action"], t["created_at"],
        ])

    csv_content = output.getvalue()
    output.close()

    filename = f"fraudguard_report_session_{session_id}.csv"

    return Response(
        csv_content,
        mimetype="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ─────────────────────────────────────────────────────────
# Static File Serving
# ─────────────────────────────────────────────────────────

@app.route("/")
def serve_home():
    return send_from_directory(STATIC_DIR, "home.html")


@app.route("/<path:filename>")
def serve_static(filename):
    return send_from_directory(STATIC_DIR, filename)


# ─────────────────────────────────────────────────────────
# Startup
# ─────────────────────────────────────────────────────────

if __name__ == "__main__":
    init_db()
    print("Starting Flask server on http://localhost:5000 ...")
    app.run(debug=True, port=5000)
