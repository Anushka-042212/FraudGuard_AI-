# 🛡️ FraudGuard AI

> An AI-powered transaction fraud detection system — upload a CSV or Excel file and get instant risk analysis powered by Groq's LLaMA 3.3 model.

![Python](https://img.shields.io/badge/Python-3.10%2B-blue?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-3.0-lightgrey?logo=flask)
![Groq](https://img.shields.io/badge/AI-Groq%20LLaMA%203.3%2070B-orange)
![SQLite](https://img.shields.io/badge/Database-SQLite-blue?logo=sqlite)
![License](https://img.shields.io/badge/License-MIT-green)

---

## 📸 Overview

FraudGuard AI analyses financial transactions and classifies each one into a risk category using a large language model. Results are stored in a local database so you can track history, view reports, and download CSVs.

---

## ✨ Features

| Feature | Description |
|---|---|
| 📂 **File Upload** | Supports CSV and Excel (`.xlsx` / `.xls`) transaction files |
| 🤖 **AI Risk Scoring** | Each transaction scored **Normal / Light / Medium / High** by LLaMA 3.3-70B via Groq |
| ⚡ **Real-time Analysis** | Transactions analysed one-by-one with live progress updates |
| 🗄️ **Session History** | All analyses persisted in a local SQLite database |
| 📊 **Analytics Dashboard** | Approval rates, block rates, and top risk factors at a glance |
| 📋 **Downloadable Reports** | Export per-session results as CSV |
| 🎨 **Modern UI** | Clean, responsive frontend — no build step required |

---

## 🚀 Quick Start

> [!IMPORTANT]
> **This project requires a Groq API Key to function.** 
> You must get a free API key from [console.groq.com](https://console.groq.com) and add it to `app.py` (Line 15) before running the application.

### Prerequisites
- Python 3.10 or higher → [python.org](https://www.python.org/downloads/)
- A free Groq API key → [console.groq.com](https://console.groq.com) *(takes ~30 seconds to get)*

### 1. Clone the repository

```bash
git clone https://github.com/Anushka-042212/FraudGuard_AI-.git
cd "FraudGuard_AI-"
```

### 2. Create a virtual environment

```bash
# Windows
python -m venv venv
venv\Scripts\activate

# macOS / Linux
python -m venv venv
source venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Add your API key

Open `app.py` and replace the value on line 15:

```python
GROQ_API_KEY = "your_groq_api_key_here"
```

### 5. Run the app

```bash
python app.py
```

Open **http://localhost:5000** in your browser. ✅

---

## 📁 Project Structure

```
fraudDec/
├── app.py                  # Flask backend — API routes & Groq integration
├── home.html               # Landing / dashboard page
├── index.html              # Main analysis page
├── risk.html               # Risk breakdown & charts page
├── reports.html            # Reports & session history page
├── script.js               # Core frontend logic (upload + live analysis)
├── risk.js                 # Risk chart rendering
├── reports.js              # Reports table logic
├── styles.css              # Global stylesheet
├── requirements.txt        # Python dependencies
└── test_transactions.csv   # Sample file to test the app quickly
```

---

## 📄 Sample Transaction Format

Your CSV/Excel file should contain transaction data. Example:

| Transaction_ID | Amount | Location | Timestamp | Merchant |
|---|---|---|---|---|
| T001 | 1500.00 | New York | 2024-01-15 08:30 | Amazon |
| T002 | 12000.00 | Lagos | 2024-01-15 08:31 | Unknown |
| T003 | 49.99 | London | 2024-01-15 09:00 | Netflix |

> Column names don't need to match exactly — the AI reads whatever context is present in the file.

A sample file `test_transactions.csv` is included in the repo.

---

## 🔄 How It Works

```
User uploads CSV/Excel
        ↓
Backend parses the file (pandas)
        ↓
Each transaction sent to Groq API (LLaMA 3.3-70B)
        ↓
AI returns: Risk Level + Reason
        ↓
Results saved to SQLite database
        ↓
User can Allow / Flag / Block each transaction
        ↓
Session saved → viewable in Reports page
```

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.10+, Flask, SQLite |
| AI Model | Groq API — `llama-3.3-70b-versatile` |
| Data Parsing | pandas, openpyxl |
| Frontend | Vanilla HTML, CSS, JavaScript |

---

## 📜 License

MIT — free to use, fork, and modify.
