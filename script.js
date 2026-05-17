document.addEventListener('DOMContentLoaded', () => {
    const uploadArea = document.getElementById('upload-area');
    const fileInput = document.getElementById('file-input');
    const runBtn = document.getElementById('run-btn');
    let selectedFile = null;

    // Trigger file input click when upload area is clicked
    uploadArea.addEventListener('click', (e) => {
        if (e.target.tagName !== 'BUTTON') {
            fileInput.click();
        }
    });

    uploadArea.querySelector('button').addEventListener('click', () => {
        fileInput.click();
    });

    // Handle file selection
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            selectedFile = e.target.files[0];
            const fileName = selectedFile.name;
            showFileSelected(fileName);
        }
    });

    // Drag and drop handlers
    uploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadArea.style.opacity = '0.7';
        uploadArea.style.borderColor = 'var(--primary-green-dark)';
    });

    uploadArea.addEventListener('dragleave', () => {
        uploadArea.style.opacity = '1';
        uploadArea.style.borderColor = 'var(--primary-green)';
    });

    uploadArea.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadArea.style.opacity = '1';
        if (e.dataTransfer.files.length > 0) {
            selectedFile = e.dataTransfer.files[0];
            fileInput.files = e.dataTransfer.files;
            const fileName = selectedFile.name;
            showFileSelected(fileName);
        }
    });

    function showFileSelected(fileName) {
        uploadArea.querySelector('p').innerHTML = `<strong>Selected file:</strong> ${fileName}`;
        uploadArea.style.backgroundColor = 'var(--primary-green)';
        uploadArea.style.borderColor = 'var(--primary-green-dark)';
        uploadArea.style.borderStyle = 'solid';
        
        const icon = uploadArea.querySelector('.upload-icon');
        icon.className = 'fa-solid fa-file-circle-check upload-icon';
        icon.style.color = 'var(--primary-green-dark)';
    }

    // --- PAUSE AND POPUP LOGIC ---
    let userResponseCallback = null;
    let currentSessionId = null;
    let currentTransactionId = null;

    function waitForUser() {
        return new Promise(resolve => {
            userResponseCallback = resolve;
        });
    }

    function handleUserAction(action) {
        if (userResponseCallback) {
            userResponseCallback(action);
            userResponseCallback = null;
        }

        // Save user action to database
        if (currentSessionId && currentTransactionId) {
            fetch('http://127.0.0.1:5000/api/update_action', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    session_id: currentSessionId,
                    transaction_id: currentTransactionId,
                    action: action,
                }),
            }).catch(err => console.warn('Could not save user action:', err));
        }

        // Hide modals
        document.getElementById('light-fraud-toast').classList.remove('show');
        document.getElementById('medium-fraud-overlay').classList.add('modal-hidden');
    }

    document.getElementById('light-allow-btn').onclick = () => handleUserAction('allowed');
    document.getElementById('light-reject-btn').onclick = () => handleUserAction('rejected');
    document.getElementById('medium-allow-btn').onclick = () => handleUserAction('allowed');
    document.getElementById('medium-reject-btn').onclick = () => handleUserAction('blocked');


    // Run Analysis Button logic connected to Backend
    runBtn.addEventListener('click', async () => {
        if (!selectedFile) {
            alert('Please select a CSV or Excel file first.');
            return;
        }

        const originalHTML = runBtn.innerHTML;
        runBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing Stream...';
        runBtn.style.opacity = '0.8';
        runBtn.style.cursor = 'not-allowed';
        runBtn.disabled = true;

        const file = selectedFile;
        const fileName = file.name.toLowerCase();
        const isExcel = fileName.endsWith('.xlsx') || fileName.endsWith('.xls');

        let transactions = [];

        try {
            if (isExcel) {
                // Send to backend for parsing
                const formData = new FormData();
                formData.append('file', file);
                const parseResp = await fetch('http://127.0.0.1:5000/api/parse_file', {
                    method: 'POST',
                    body: formData,
                });
                const parseData = await parseResp.json();
                if (!parseData.success) {
                    alert('Error parsing file: ' + parseData.error);
                    resetRunButton(runBtn, originalHTML);
                    return;
                }
                transactions = parseData.data;
            } else {
                // Parse CSV client-side
                const csvData = await file.text();
                const rows = csvData.split('\n').filter(r => r.trim());
                const headers = rows[0].split(',');
                for (let i = 1; i < Math.min(rows.length, 21); i++) {
                    const values = rows[i].split(',');
                    let obj = {};
                    headers.forEach((h, j) => {
                        obj[h.trim()] = values[j] ? values[j].trim() : "";
                    });
                    transactions.push(obj);
                }
            }
        } catch (err) {
            alert('Error reading file: ' + err.message);
            resetRunButton(runBtn, originalHTML);
            return;
        }

        // ── Start a new session in the database ──
        let sessionId = null;
        try {
            const sessionResp = await fetch('http://127.0.0.1:5000/api/session/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filename: file.name,
                    total_transactions: transactions.length,
                }),
            });
            const sessionData = await sessionResp.json();
            if (sessionData.success) {
                sessionId = sessionData.session_id;
                currentSessionId = sessionId;
                console.log('Session started:', sessionId);
            }
        } catch (err) {
            console.warn('Could not start session (DB may be unavailable):', err);
        }

        // Stream transactions one by one
        await processTransactionsStream(transactions, sessionId);

        // ── Finalize the session ──
        if (sessionId) {
            try {
                await fetch(`http://127.0.0.1:5000/api/session/${sessionId}/complete`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                });
                console.log('Session', sessionId, 'completed.');
            } catch (err) {
                console.warn('Could not finalize session:', err);
            }
        }

        runBtn.innerHTML = '<i class="fa-solid fa-check"></i> Stream Complete';
        runBtn.style.backgroundColor = 'var(--primary-green-dark)';
        
        setTimeout(() => {
            resetRunButton(runBtn, originalHTML);
        }, 3000);
    });

    function resetRunButton(btn, originalHTML) {
        btn.innerHTML = originalHTML;
        btn.style.opacity = '1';
        btn.style.cursor = 'pointer';
        btn.disabled = false;
        btn.style.backgroundColor = 'var(--card-bg)';
    }

    let highRiskCount = 0;

    async function processTransactionsStream(transactions, sessionId) {
        const runningBody = document.getElementById('running-body');
        const pausedBody = document.getElementById('paused-body');
        const alertsList = document.getElementById('alerts-list');
        const alertBadge = document.querySelector('.card-header.alert-header .badge');

        // Clear existing tables
        runningBody.innerHTML = '';
        highRiskCount = 0;

        for (let i = 0; i < transactions.length; i++) {
            const txn = transactions[i];

            // Add placeholder row before request
            const tempTr = document.createElement('tr');
            tempTr.innerHTML = `
                <td>${txn.Transaction_ID || '?'}</td>
                <td><i class="fa-solid fa-spinner fa-spin text-muted"></i> Analyzing...</td>
                <td></td>
                <td><span class="status-badge" style="background-color:#eee; color:#aaa;">Pending</span></td>
            `;
            runningBody.prepend(tempTr);

            try {
                const response = await fetch('http://127.0.0.1:5000/api/analyze_single', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        transaction: txn,
                        session_id: sessionId,  // Pass session_id to save to DB
                    })
                });

                const result = await response.json();
                
                if (!result.success) {
                    tempTr.innerHTML = `<td colspan="4" style="color:red">Error: ${result.error}</td>`;
                    continue;
                }

                const data = result.data[0];
                let statusText = data.Risk_Level || 'Normal';
                let statusClass = 'status-low';

                if (statusText.toLowerCase() === 'light') statusClass = 'status-low'; // Will style light diff if needed
                if (statusText.toLowerCase() === 'medium') statusClass = 'status-medium';
                if (statusText.toLowerCase() === 'high') statusClass = 'status-high';

                // Update the temp row
                tempTr.innerHTML = `
                    <td>${data.Transaction_ID}</td>
                    <td>${data.Amount}</td>
                    <td>${data.Location}</td>
                    <td><span class="status-badge ${statusClass}">${statusText}</span></td>
                `;

                // Handle Fraud Popups
                if (statusText.toLowerCase() === 'light') {
                    currentTransactionId = data.Transaction_ID;
                    document.getElementById('light-fraud-reason').innerText = data.Reason || "Suspicious details needing quick review.";
                    document.getElementById('light-fraud-toast').classList.add('show');
                    await waitForUser(); // execution pauses here
                } 
                else if (statusText.toLowerCase() === 'medium') {
                    currentTransactionId = data.Transaction_ID;
                    document.getElementById('medium-fraud-id').innerText = data.Transaction_ID;
                    document.getElementById('medium-fraud-reason').innerText = data.Reason || "Elevated signs of fraud detected. Authorize carefully.";
                    document.getElementById('medium-fraud-overlay').classList.remove('modal-hidden');
                    await waitForUser(); // execution pauses here
                } 
                else if (statusText.toLowerCase() === 'high') {
                    // Auto-blocked — save action to DB
                    if (sessionId) {
                        fetch('http://127.0.0.1:5000/api/update_action', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                session_id: sessionId,
                                transaction_id: data.Transaction_ID,
                                action: 'auto-blocked',
                            }),
                        }).catch(err => console.warn('Could not save auto-block action:', err));
                    }

                    // Directly to admin log
                    highRiskCount++;
                    alertBadge.textContent = highRiskCount;

                    // Add to Alerts pane
                    if(alertsList.querySelector('.empty-state')) {
                        alertsList.innerHTML = '';
                    }

                    const alertItem = document.createElement('div');
                    alertItem.className = 'alert-item';
                    alertItem.style.marginBottom = '10px';
                    alertItem.style.padding = '10px';
                    alertItem.style.backgroundColor = 'var(--primary-pink-light)';
                    alertItem.style.borderRadius = '8px';
                    alertItem.innerHTML = `
                        <div style="font-weight:bold; color:var(--primary-pink-dark)">${data.Transaction_ID} Rejected</div>
                        <div style="font-size: 0.9em;">${data.Reason}</div>
                    `;
                    alertsList.appendChild(alertItem);

                    // Add to paused bottom table (Admin Console)
                    if(pausedBody.querySelector('.empty-state')) {
                        pausedBody.innerHTML = '';
                    }
                    const pausedTr = document.createElement('tr');
                    pausedTr.innerHTML = `
                        <td>${data.Transaction_ID}</td>
                        <td>${data.Amount}</td>
                        <td><strong>HIGH FRAUD:</strong> ${data.Reason}</td>
                        <td><button class="btn btn-primary" style="padding: 5px 10px; font-size: 0.8rem;">Review Block</button></td>
                    `;
                    pausedBody.prepend(pausedTr);
                }
                else {
                    // Normal — save action as "approved" to DB
                    if (sessionId) {
                        fetch('http://127.0.0.1:5000/api/update_action', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                session_id: sessionId,
                                transaction_id: data.Transaction_ID,
                                action: 'approved',
                            }),
                        }).catch(err => console.warn('Could not save approve action:', err));
                    }
                }

            } catch (error) {
                tempTr.innerHTML = `<td colspan="4" style="color:red">Server offline or API error.</td>`;
                break; // Stop stream on fatal error
            }

            // Small delay for visual effect
            await new Promise(r => setTimeout(r, 800));
        }
    }
});
