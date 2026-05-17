/**
 * reports.js — Fetches report data from the DB and populates the Reports page.
 */
document.addEventListener('DOMContentLoaded', async () => {
    await loadReports();
    setupGenerateButton();
});


async function loadReports() {
    const tbody = document.getElementById('reports-body');
    if (!tbody) return;

    try {
        const resp = await fetch('http://127.0.0.1:5000/api/reports');
        const data = await resp.json();

        if (!data.success || data.reports.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="empty-state">
                        <i class="fa-solid fa-folder-open"></i><br>
                        No reports generated yet. Run an analysis in the Live Dashboard to generate your first report.
                    </td>
                </tr>`;
            return;
        }

        tbody.innerHTML = '';
        data.reports.forEach((report, index) => {
            const tr = document.createElement('tr');
            tr.style.animation = `fadeSlideIn 0.3s ease ${index * 0.05}s both`;

            const date = new Date(report.created_at).toLocaleString();
            const statusClass = report.status === 'completed' ? 'status-low' : 'status-medium';
            const statusLabel = report.status === 'completed' ? 'Completed' : 'In Progress';

            const riskSummary = `
                <span class="mini-badge normal" title="Normal">${report.normal_count || 0}</span>
                <span class="mini-badge light" title="Light">${report.light_count || 0}</span>
                <span class="mini-badge medium" title="Medium">${report.medium_count || 0}</span>
                <span class="mini-badge high" title="High">${report.high_count || 0}</span>
            `;

            tr.innerHTML = `
                <td>
                    <div style="font-weight: 600;">${report.report_name}</div>
                    <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">
                        ${report.total_transactions} transactions analyzed
                    </div>
                </td>
                <td style="color: var(--text-muted); font-size: 0.9rem;">${date}</td>
                <td><span class="status-badge ${statusClass}">${statusLabel}</span></td>
                <td><div style="display: flex; gap: 4px;">${riskSummary}</div></td>
                <td style="font-weight: 600;">CSV</td>
                <td>
                    <div style="display: flex; gap: 8px;">
                        <button class="btn btn-primary btn-sm" onclick="downloadReport(${report.id})" title="Download CSV">
                            <i class="fa-solid fa-download"></i> Download
                        </button>
                        <button class="btn btn-sm" onclick="viewDetails(${report.id})" 
                                style="background: var(--green-light); border: 1px solid var(--primary-green); color: var(--primary-green-dark);"
                                title="View Details">
                            <i class="fa-solid fa-eye"></i>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

    } catch (err) {
        console.error('Could not load reports:', err);
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="empty-state" style="color: var(--primary-pink-dark);">
                    <i class="fa-solid fa-plug-circle-xmark"></i><br>
                    Could not connect to server. Make sure Flask is running.
                </td>
            </tr>`;
    }
}


async function downloadReport(sessionId) {
    try {
        const response = await fetch(`http://127.0.0.1:5000/api/reports/${sessionId}/download`);
        if (!response.ok) throw new Error('Download failed');

        // Extract filename from Content-Disposition header, or use a default
        const disposition = response.headers.get('Content-Disposition');
        let filename = `fraudguard_report_session_${sessionId}.csv`;
        if (disposition && disposition.includes('filename=')) {
            const match = disposition.match(/filename[^;=\n]*=(['"]?)([^'";\n]*)\1/);
            if (match && match[2]) filename = match[2];
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } catch (err) {
        console.error('Download error:', err);
        alert('Failed to download report. Make sure the server is running.');
    }
}


async function viewDetails(sessionId) {
    const modal = document.getElementById('detail-modal-overlay');
    const body = document.getElementById('detail-modal-body');

    if (!modal || !body) return;

    body.innerHTML = `
        <div style="text-align: center; padding: 40px;">
            <i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: var(--primary-green-dark);"></i>
            <p style="margin-top: 12px; color: var(--text-muted);">Loading session details…</p>
        </div>`;

    modal.classList.remove('modal-hidden');

    try {
        const resp = await fetch(`http://127.0.0.1:5000/api/history/${sessionId}`);
        const data = await resp.json();

        if (!data.success) {
            body.innerHTML = `<p style="color:red;">Error: ${data.error}</p>`;
            return;
        }

        const session = data.session;
        const txns = data.transactions;

        let tableRows = txns.map(t => {
            let statusClass = 'status-low';
            const level = (t.risk_level || 'normal').toLowerCase();
            if (level === 'medium') statusClass = 'status-medium';
            if (level === 'high') statusClass = 'status-high';

            let actionBadge = '';
            if (t.user_action && t.user_action !== 'N/A') {
                const actionColor = t.user_action.includes('block') || t.user_action === 'rejected' 
                    ? 'var(--primary-pink-dark)' : 'var(--primary-green-dark)';
                actionBadge = `<span style="color: ${actionColor}; font-weight: 600; font-size: 0.85rem;">
                    ${t.user_action}
                </span>`;
            } else {
                actionBadge = `<span style="color: var(--text-muted); font-size: 0.85rem;">—</span>`;
            }

            return `
                <tr>
                    <td style="font-weight: 600;">${t.transaction_id}</td>
                    <td>${t.amount}</td>
                    <td>${t.location}</td>
                    <td><span class="status-badge ${statusClass}">${t.risk_level}</span></td>
                    <td style="font-size: 0.9rem; max-width: 250px;">${t.reason || ''}</td>
                    <td>${actionBadge}</td>
                </tr>`;
        }).join('');

        body.innerHTML = `
            <div style="margin-bottom: 20px;">
                <h3 style="margin-bottom: 8px;">
                    <i class="fa-solid fa-file-csv" style="color: var(--primary-green-dark);"></i>
                    ${session.filename}
                </h3>
                <p style="color: var(--text-muted); font-size: 0.9rem;">
                    Session #${session.id} · ${new Date(session.created_at).toLocaleString()} · 
                    ${session.total_transactions} transactions
                </p>
                <div style="display: flex; gap: 8px; margin-top: 10px;">
                    <span class="mini-badge normal">${session.normal_count} Normal</span>
                    <span class="mini-badge light">${session.light_count} Light</span>
                    <span class="mini-badge medium">${session.medium_count} Medium</span>
                    <span class="mini-badge high">${session.high_count} High</span>
                </div>
            </div>
            <div class="table-responsive">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Txn ID</th>
                            <th>Amount</th>
                            <th>Location</th>
                            <th>Risk</th>
                            <th>Reason</th>
                            <th>Action</th>
                        </tr>
                    </thead>
                    <tbody>${tableRows}</tbody>
                </table>
            </div>
        `;

    } catch (err) {
        body.innerHTML = `<p style="color: var(--primary-pink-dark);">Could not load details. Is the server running?</p>`;
    }
}


function closeDetailModal() {
    const modal = document.getElementById('detail-modal-overlay');
    if (modal) modal.classList.add('modal-hidden');
}


function setupGenerateButton() {
    const btn = document.getElementById('generate-report-btn');
    if (!btn) return;

    btn.addEventListener('click', () => {
        // Redirect to the Live Dashboard to run a new analysis
        window.location.href = 'index.html';
    });
}
