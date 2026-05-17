/**
 * risk.js — Fetches real data from the DB and populates the Risk Analytics page.
 */
document.addEventListener('DOMContentLoaded', async () => {
    await loadStats();
    await loadRecentSessions();
});


async function loadStats() {
    const approvalEl = document.getElementById('stat-approval-rate');
    const blockEl = document.getElementById('stat-block-rate');
    const reviewsEl = document.getElementById('stat-manual-reviews');
    const totalEl = document.getElementById('stat-total-analyzed');
    const riskFactorsContainer = document.getElementById('risk-factors-list');

    try {
        const resp = await fetch('http://127.0.0.1:5000/api/stats');
        const data = await resp.json();

        if (!data.success) {
            console.error('Stats fetch failed:', data.error);
            return;
        }

        const stats = data.stats;

        // Animate counter values
        animateValue(approvalEl, 0, stats.approval_rate, '%');
        animateValue(blockEl, 0, stats.block_rate, '%');
        animateValue(reviewsEl, 0, stats.manual_reviews, '');
        animateValue(totalEl, 0, stats.total_analyzed, '');

        // Populate top risk factors
        if (data.top_risk_factors && data.top_risk_factors.length > 0) {
            riskFactorsContainer.innerHTML = '';
            data.top_risk_factors.forEach((factor, index) => {
                const item = document.createElement('div');
                item.className = 'risk-factor-item';
                item.style.cssText = `
                    display: flex; justify-content: space-between; align-items: center;
                    padding: 14px 16px; border-radius: 12px; margin-bottom: 10px;
                    background: ${factor.risk_level.toLowerCase() === 'high' ? 'var(--pink-light)' : '#fff7ed'};
                    border-left: 4px solid ${factor.risk_level.toLowerCase() === 'high' ? 'var(--primary-pink-dark)' : '#fbbf24'};
                    animation: fadeSlideIn 0.3s ease ${index * 0.1}s both;
                `;
                item.innerHTML = `
                    <div style="flex:1;">
                        <div style="font-weight: 600; font-size: 0.95rem; margin-bottom: 4px; color: var(--text-main);">
                            ${truncateText(factor.reason, 80)}
                        </div>
                        <span class="status-badge ${factor.risk_level.toLowerCase() === 'high' ? 'status-high' : 'status-medium'}" 
                              style="font-size: 0.75rem; padding: 3px 10px;">
                            ${factor.risk_level}
                        </span>
                    </div>
                    <div style="font-weight: 700; font-size: 1.1rem; color: var(--text-muted); min-width: 40px; text-align: right;">
                        ×${factor.count}
                    </div>
                `;
                riskFactorsContainer.appendChild(item);
            });
        } else {
            riskFactorsContainer.innerHTML = `
                <div class="empty-state">
                    <i class="fa-solid fa-clipboard-question"></i>
                    <p>No risk factors identified yet.</p>
                </div>`;
        }

    } catch (err) {
        console.error('Could not load stats:', err);
        if (approvalEl) approvalEl.textContent = '--';
        if (blockEl) blockEl.textContent = '--';
        if (reviewsEl) reviewsEl.textContent = '--';
        if (totalEl) totalEl.textContent = '--';
    }
}


async function loadRecentSessions() {
    const container = document.getElementById('recent-sessions-body');
    if (!container) return;

    try {
        const resp = await fetch('http://127.0.0.1:5000/api/history');
        const data = await resp.json();

        if (!data.success || data.sessions.length === 0) {
            container.innerHTML = `
                <tr>
                    <td colspan="6" class="empty-state">
                        <i class="fa-solid fa-clock-rotate-left"></i><br>
                        No analysis sessions yet. Run your first analysis from the Live Dashboard.
                    </td>
                </tr>`;
            return;
        }

        container.innerHTML = '';
        data.sessions.forEach((session, index) => {
            const tr = document.createElement('tr');
            tr.style.animation = `fadeSlideIn 0.3s ease ${index * 0.05}s both`;

            const date = new Date(session.created_at).toLocaleString();
            const statusClass = session.status === 'completed' ? 'status-low' : 'status-medium';
            const statusLabel = session.status === 'completed' ? 'Completed' : 'Running';

            tr.innerHTML = `
                <td style="font-weight: 600;">#${session.id}</td>
                <td>
                    <i class="fa-solid fa-file-csv" style="color: var(--primary-green-dark); margin-right: 6px;"></i>
                    ${session.filename}
                </td>
                <td>${session.total_transactions}</td>
                <td>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <span class="mini-badge normal">${session.normal_count || 0}</span>
                        <span class="mini-badge light">${session.light_count || 0}</span>
                        <span class="mini-badge medium">${session.medium_count || 0}</span>
                        <span class="mini-badge high">${session.high_count || 0}</span>
                    </div>
                </td>
                <td><span class="status-badge ${statusClass}">${statusLabel}</span></td>
                <td style="color: var(--text-muted); font-size: 0.9rem;">${date}</td>
            `;
            container.appendChild(tr);
        });

    } catch (err) {
        console.error('Could not load sessions:', err);
        container.innerHTML = `
            <tr>
                <td colspan="6" class="empty-state" style="color: var(--primary-pink-dark);">
                    <i class="fa-solid fa-plug-circle-xmark"></i><br>
                    Could not connect to server. Make sure Flask is running.
                </td>
            </tr>`;
    }
}


// ── Helpers ──

function animateValue(el, start, end, suffix) {
    if (!el) return;
    const duration = 1200;
    const startTime = performance.now();
    const isFloat = String(end).includes('.');

    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // Ease-out cubic
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = start + (end - start) * eased;
        el.textContent = (isFloat ? current.toFixed(1) : Math.round(current)) + suffix;
        if (progress < 1) requestAnimationFrame(update);
    }

    requestAnimationFrame(update);
}


function truncateText(text, maxLen) {
    if (!text) return '';
    return text.length > maxLen ? text.substring(0, maxLen) + '…' : text;
}
