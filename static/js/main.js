/**
 * UPnP Tools — Main Application Logic
 */
document.addEventListener('DOMContentLoaded', () => {
    console.log("UPnP Tools: DOMContentLoaded loaded (v" + Math.random().toString(36).substring(7) + ")");

    // ── State ───────────────────────────────────────────────────────────
    let discoveredDevices = [];
    let currentIGDUrl = null;
    let currentIGDServiceType = null;

    // ── DOM Elements ────────────────────────────────────────────────────
    const btnScan = document.getElementById('btn-scan');
    const btnScanInline = document.getElementById('btn-scan-inline');
    const btnRefreshIgd = document.getElementById('btn-refresh-igd');
    const scanIndicator = document.getElementById('scan-indicator');
    const scanIndicatorTop = document.getElementById('scan-indicator-top');
    const statusText = document.getElementById('status-text');
    const statusTextTop = document.getElementById('status-text-top');
    const deviceGrid = document.getElementById('device-grid');

    const navDashboard = document.getElementById('nav-dashboard');
    const navIgd = document.getElementById('nav-igd');
    const viewDashboard = document.getElementById('view-dashboard');
    const viewIgd = document.getElementById('view-igd');

    const modalOverlay = document.getElementById('device-modal');
    const modalContent = document.getElementById('modal-content');
    const btnCloseModal = document.getElementById('btn-close-modal');

    const igdExtIp = document.getElementById('igd-ext-ip');
    const igdName = document.getElementById('igd-name');
    const formAddMapping = document.getElementById('form-add-mapping');
    const tbodyMappings = document.getElementById('tbody-mappings');
    const btnMyIp = document.getElementById('btn-my-ip');
    const btnShutdown = document.getElementById('btn-shutdown');

    // Mobile nav
    const hamburger = document.getElementById('hamburger');
    const sidebar = document.getElementById('sidebar');
    const navOverlay = document.getElementById('nav-overlay');

    const pageTitle = document.getElementById('page-title');
    const pageSubtitle = document.getElementById('page-subtitle');

    // ── Helper: Update Status ────────────────────────────────────────────
    function setStatus(text, scanning = false) {
        if (statusText) statusText.textContent = text;
        if (statusTextTop) statusTextTop.textContent = text;
        if (scanning) {
            scanIndicator?.classList.add('scanning');
            scanIndicatorTop?.classList.add('scanning');
        } else {
            setTimeout(() => {
                scanIndicator?.classList.remove('scanning');
                scanIndicatorTop?.classList.remove('scanning');
            }, 300);
        }
    }

    // ── Mobile Navigation ───────────────────────────────────────────────
    function openNav() {
        sidebar?.classList.add('open');
        navOverlay?.classList.add('show');
        hamburger?.classList.add('open');
        hamburger?.setAttribute('aria-expanded', 'true');
        document.body.style.overflow = 'hidden';
        navOverlay?.removeAttribute('aria-hidden');
    }

    function closeNav() {
        sidebar?.classList.remove('open');
        navOverlay?.classList.remove('show');
        hamburger?.classList.remove('open');
        hamburger?.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
        navOverlay?.setAttribute('aria-hidden', 'true');
    }

    hamburger?.addEventListener('click', () => {
        if (sidebar?.classList.contains('open')) closeNav();
        else openNav();
    });

    navOverlay?.addEventListener('click', closeNav);

    // Close nav on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeNav();
            if (modalOverlay?.classList.contains('active')) closeModal();
        }
    });

    // ── View Transitions ─────────────────────────────────────────────────
    function switchView(viewId) {
        closeNav();
        document.querySelectorAll('.view').forEach(el => {
            el.classList.remove('active');
            el.setAttribute('aria-hidden', 'true');
        });
        document.querySelectorAll('.nav-item').forEach(el => {
            el.classList.remove('active');
            el.removeAttribute('aria-current');
        });

        let targetView, targetNav, title, sub;
        if (viewId === 'dashboard') {
            targetView = viewDashboard;
            targetNav = navDashboard;
            title = 'Network Devices';
            sub = 'Discover and manage UPnP devices on your local network.';
        } else if (viewId === 'igd') {
            targetView = viewIgd;
            targetNav = navIgd;
            title = 'Port Manager';
            sub = 'Manage router port forwarding rules via IGD.';
        }

        if (!targetView) return;

        setTimeout(() => {
            targetView.classList.add('active');
            targetView.setAttribute('aria-hidden', 'false');
            targetNav?.classList.add('active');
            targetNav?.setAttribute('aria-current', 'page');
            if (pageTitle) pageTitle.textContent = title;
            if (pageSubtitle) pageSubtitle.textContent = sub;
            if (viewId === 'igd' && currentIGDUrl) loadIgdData();
        }, 40);
    }

    navDashboard?.addEventListener('click', (e) => { e.preventDefault(); switchView('dashboard'); });
    navIgd?.addEventListener('click', (e) => { e.preventDefault(); switchView('igd'); });

    // ── Scan Network ─────────────────────────────────────────────────────
    async function doScan(btn) {
        if (!btn) return;
        const origHtml = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-inline"></span> Scanning…`;
        setStatus('Scanning network (3s)…', true);

        deviceGrid.innerHTML = `
            <div class="skeleton"></div>
            <div class="skeleton"></div>
            <div class="skeleton"></div>
        `;

        navIgd.style.display = 'none';
        navIgd.setAttribute('aria-hidden', 'true');
        currentIGDUrl = null;
        currentIGDServiceType = null;

        try {
            const res = await fetch('/api/scan');
            const data = await res.json();
            if (data.status === 'success') {
                discoveredDevices = data.devices;
                renderDevices(discoveredDevices);
                setStatus(`Found ${discoveredDevices.length} device${discoveredDevices.length !== 1 ? 's' : ''}`);
            } else {
                deviceGrid.innerHTML = renderEmptyState('Scan failed. Please try again.');
                setStatus('Scan failed');
            }
        } catch (err) {
            console.error(err);
            deviceGrid.innerHTML = renderEmptyState('Network error. Is the server running?');
            setStatus('Error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = origHtml;
            setTimeout(() => setStatus('Ready'), 4000);
        }
    }

    btnScan?.addEventListener('click', () => doScan(btnScan));
    btnScanInline?.addEventListener('click', () => doScan(btnScanInline));

    // ── Render Devices ───────────────────────────────────────────────────
    function renderEmptyState(msg) {
        return `
        <div class="empty-state" role="listitem">
            <div class="empty-icon">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
            </div>
            <h3>No devices found</h3>
            <p>${msg}</p>
        </div>`;
    }

    function renderDevices(devices) {
        if (devices.length === 0) {
            deviceGrid.innerHTML = renderEmptyState('No UPnP devices responded. Make sure UPnP is enabled on your router.');
            return;
        }
        deviceGrid.innerHTML = '';
        devices.forEach((dev) => {
            const card = document.createElement('div');
            card.className = 'device-card';
            card.setAttribute('role', 'listitem');
            card.setAttribute('tabindex', '0');
            card.setAttribute('aria-label', `Device at ${dev.ip}`);
            const shortName = (dev.server || 'Unknown').split('/')[0].split(' ').slice(0, 3).join(' ');
            card.innerHTML = `
                <div class="card-icon-row">
                    <div class="card-device-icon" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                            <rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 3H8M12 3v4"/><circle cx="12" cy="14" r="2"/>
                        </svg>
                    </div>
                    <span class="badge badge-tcp" style="font-size:0.65rem;">UPnP</span>
                </div>
                <h3>${escHtml(shortName)}</h3>
                <div class="card-meta">
                    <div class="card-meta-row"><span class="card-meta-label">IP</span><span class="card-meta-value">${escHtml(dev.ip)}</span></div>
                    <div class="card-meta-row"><span class="card-meta-label">Server</span><span class="card-meta-value" style="opacity:0.7; font-size:0.7rem;">${escHtml(dev.server || '—').substring(0, 48)}</span></div>
                </div>
                <div class="card-footer-row"><span class="card-view-link">View Details<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg></span></div>
            `;
            card.addEventListener('click', () => fetchDeviceInfo(dev.location));
            card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fetchDeviceInfo(dev.location); } });
            deviceGrid.appendChild(card);
        });
    }

    // ── Device Info Modal ────────────────────────────────────────────────
    async function fetchDeviceInfo(locationUrl) {
        openModal();
        document.getElementById('modal-title').textContent = 'Loading Device Info…';
        modalContent.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;"><div class="skeleton-line" style="width:60%"></div><div class="skeleton-line" style="width:80%;margin-top:8px"></div><div class="skeleton-line" style="width:70%"></div><div class="skeleton-line" style="width:50%;margin-top:16px"></div><div class="skeleton-line" style="width:90%"></div><div class="skeleton-line" style="width:65%"></div></div>`;
        try {
            const res = await fetch('/api/device_info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: locationUrl }) });
            const data = await res.json();
            if (data.status === 'success') {
                const dev = data.device;
                document.getElementById('modal-title').textContent = dev.friendly_name || 'Unknown Device';
                let html = `
                    <div class="detail-row"><span class="detail-label">Manufacturer</span><span class="detail-value">${escHtml(dev.manufacturer || '—')}</span></div>
                    <div class="detail-row"><span class="detail-label">Model</span><span class="detail-value">${escHtml(dev.model_name || '—')}</span></div>
                    <div class="detail-row"><span class="detail-label">Device Type</span><span class="detail-value detail-value-mono">${escHtml(dev.device_type || '—')}</span></div>
                `;
                if (dev.igd_control_url) {
                    html += `<div style="margin: 20px 0 0;"><span class="badge badge-active" style="font-size:0.78rem;padding:5px 12px;"><span class="badge-dot"></span>IGD Router Detected</span><p style="margin-top:10px;font-size:0.82rem;color:var(--clr-text-muted);">This device supports Port Mapping control via UPnP IGD.</p></div><button id="btn-manage-router" class="btn btn-primary" style="width:100%;margin-top:16px;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><line x1="6" y1="12" x2="18" y2="12"/><circle cx="6" cy="12" r="1.5" fill="currentColor"/><circle cx="18" cy="12" r="1.5" fill="currentColor"/></svg>Manage Router Ports</button>`;
                    currentIGDUrl = dev.igd_control_url;
                    currentIGDServiceType = dev.igd_service_type;
                    igdName.textContent = dev.friendly_name || '—';
                    showNavIgd();
                }
                modalContent.innerHTML = html;
                document.getElementById('btn-manage-router')?.addEventListener('click', () => { closeModal(); switchView('igd'); });
            } else { modalContent.innerHTML = `<p style="color:var(--clr-danger);font-size:0.875rem;">Failed to parse device XML.</p>`; }
        } catch (err) { modalContent.innerHTML = `<p style="color:var(--clr-danger);font-size:0.875rem;">Network error.</p>`; }
    }

    function showNavIgd() { navIgd.style.display = 'flex'; navIgd.removeAttribute('aria-hidden'); }
    function openModal() { modalOverlay.classList.add('active'); modalOverlay.removeAttribute('aria-hidden'); document.body.style.overflow = 'hidden'; btnCloseModal?.focus(); }
    function closeModal() { modalOverlay.classList.remove('active'); modalOverlay.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; }
    btnCloseModal?.addEventListener('click', closeModal);
    modalOverlay?.addEventListener('click', (e) => { if (e.target === modalOverlay) closeModal(); });

    // ── IGD Data ─────────────────────────────────────────────────────────
    btnRefreshIgd?.addEventListener('click', () => {
        const orig = btnRefreshIgd.innerHTML;
        btnRefreshIgd.innerHTML = `<span class="spinner-inline"></span> Refreshing`; btnRefreshIgd.disabled = true;
        loadIgdData().finally(() => { btnRefreshIgd.innerHTML = orig; btnRefreshIgd.disabled = false; });
    });

    async function loadIgdData() {
        if (!currentIGDUrl || !currentIGDServiceType) return;
        igdExtIp.textContent = '—';
        tbodyMappings.innerHTML = `<tr><td colspan="6"><div style="display:flex;flex-direction:column;gap:8px;padding:8px 0;"><div class="skeleton-line" style="width:80%"></div><div class="skeleton-line" style="width:60%"></div><div class="skeleton-line" style="width:70%"></div></div></td></tr>`;
        try {
            const res = await fetch('/api/igd/external_ip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ control_url: currentIGDUrl, service_type: currentIGDServiceType }) });
            const data = await res.json(); igdExtIp.textContent = data.status === 'success' ? data.external_ip : '—';
        } catch { igdExtIp.textContent = 'Error'; }
        try {
            const res = await fetch('/api/igd/mappings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ control_url: currentIGDUrl, service_type: currentIGDServiceType }) });
            const data = await res.json();
            if (data.status === 'success') renderMappings(data.mappings);
            else tbodyMappings.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--clr-danger);">Failed to load rules.</td></tr>`;
        } catch { tbodyMappings.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--clr-danger);">Network error.</td></tr>`; }
    }

    function renderMappings(mappings) {
        if (mappings.length === 0) { tbodyMappings.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--clr-text-muted);font-size:0.85rem;">No port mapping rules found.</td></tr>`; return; }
        tbodyMappings.innerHTML = '';
        mappings.forEach(m => {
            const tr = document.createElement('tr');
            tr.innerHTML = `<td class="td-desc">${escHtml(m.NewPortMappingDescription || '—')}</td><td><span class="badge ${m.NewProtocol === 'TCP' ? 'badge-tcp' : 'badge-udp'}">${escHtml(m.NewProtocol)}</span></td><td class="td-port">${escHtml(m.NewExternalPort)}</td><td class="td-target">${m.NewInternalClient}:${m.NewInternalPort}</td><td class="td-lease">${m.NewLeaseDuration === '0' ? 'Permanent' : m.NewLeaseDuration + 's'}</td><td class="td-actions"><button class="btn btn-danger btn-sm btn-delete-rule" data-port="${m.NewExternalPort}" data-proto="${m.NewProtocol}">Delete</button></td>`;
            tbodyMappings.appendChild(tr);
        });
        document.querySelectorAll('.btn-delete-rule').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (!confirm('Delete this rule?')) return;
                btn.disabled = true;
                const port = btn.getAttribute('data-port'), proto = btn.getAttribute('data-proto');
                await deleteMapping(port, proto);
            });
        });
    }

    btnMyIp?.addEventListener('click', async (e) => {
        e.preventDefault(); const orig = btnMyIp.textContent; btnMyIp.textContent = '…';
        try {
            const res = await fetch('/api/local_ip');
            const data = await res.json();
            if (data.status === 'success') { document.getElementById('map-ip').value = data.ip; }
        } catch { } finally { btnMyIp.textContent = orig; }
    });

    formAddMapping?.addEventListener('submit', async (e) => {
        e.preventDefault(); if (!currentIGDUrl) return;
        const btnSubmit = formAddMapping.querySelector('button[type="submit"]'), origHtml = btnSubmit.innerHTML;
        btnSubmit.disabled = true; btnSubmit.innerHTML = `<span class="spinner-inline"></span> Adding…`;
        const protocol = document.getElementById('map-protocol').value, protocols = protocol === 'TCP,UDP' ? ['TCP', 'UDP'] : [protocol];
        let allSuccess = true;
        for (const proto of protocols) {
            try {
                const res = await fetch('/api/igd/add_mapping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ control_url: currentIGDUrl, service_type: currentIGDServiceType, description: document.getElementById('map-desc').value, external_port: document.getElementById('map-ext-port').value, internal_port: document.getElementById('map-int-port').value, internal_client: document.getElementById('map-ip').value, protocol: proto }) });
                const data = await res.json(); if (data.status !== 'success') allSuccess = false;
            } catch { allSuccess = false; }
        }
        btnSubmit.disabled = false; btnSubmit.innerHTML = origHtml;
        if (allSuccess) { formAddMapping.reset(); showToast('Success!', 'success'); loadIgdData(); }
        else { showToast('Failed to add mapping.', 'error'); }
    });

    async function deleteMapping(extPort, protocol) {
        if (!currentIGDUrl) return;
        try {
            const res = await fetch('/api/igd/delete_mapping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ control_url: currentIGDUrl, service_type: currentIGDServiceType, external_port: extPort, protocol: protocol }) });
            const data = await res.json();
            if (data.status === 'success') { showToast('Deleted!', 'success'); loadIgdData(); }
            else showToast('Delete failed.', 'error');
        } catch { showToast('Error.', 'error'); }
    }

    function escHtml(str) { const d = document.createElement('div'); d.appendChild(document.createTextNode(String(str ?? ''))); return d.innerHTML; }

    function showToast(message, type = 'info', duration = 4000) {
        const container = document.getElementById('toast-container'); if (!container) return;
        const toast = document.createElement('div'); toast.className = `toast toast-${type}`;
        toast.innerHTML = `<div class="toast-content"><div class="toast-message">${escHtml(message)}</div></div>`;
        container.appendChild(toast); toast.classList.add('show');
        setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 500); }, duration || 3000);
    }

    // ── Shutdown ─────────────────────────────────────────────────────────
    window.handleShutdown = function () {
        console.log("Visual shutdown triggered");

        // Show the professional blurred overlay
        const overlay = document.getElementById('shutdown-overlay');
        if (overlay) {
            overlay.classList.add('show');
            overlay.removeAttribute('aria-hidden');
        }

        // Fire the shutdown request
        fetch('/api/shutdown', { method: 'POST', mode: 'no-cors' }).catch(() => { });

        const btn = document.getElementById('btn-shutdown');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = 'Stopped';
        }

        // Delay closing slightly so user can see the "Service Standby" message
        setTimeout(() => {
            window.close();
        }, 2500);
    };

    if (btnShutdown) {
        btnShutdown.addEventListener('click', (e) => {
            e.preventDefault();
            window.handleShutdown();
        });
    }
});
