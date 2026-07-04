// ==================== WebSocket ====================
const socket = new WebSocket(`ws://${window.location.host}`);
let selectedClientId = null;
let clientsData = new Map();
let mapMarkers = new Map();

// ==================== Peta ====================
const map = L.map('map').setView([-2.5, 118], 5);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

// ==================== Elemen DOM ====================
const targetList = document.getElementById('targetList');
const detailPanel = document.getElementById('detailPanel');
const logContainer = document.getElementById('logContainer');
const activeCount = document.getElementById('activeCount');
const totalCount = document.getElementById('totalCount');
const connectionStatus = document.getElementById('connectionStatus');

let totalConnections = 0;

// ==================== Koneksi WebSocket ====================
socket.onopen = () => {
    connectionStatus.textContent = 'Terhubung';
    connectionStatus.classList.add('connected');
    // Ambil state awal
    fetch('/api/state')
        .then(r => r.json())
        .then(state => {
            state.clients.forEach(c => {
                clientsData.set(c.id, c);
                addOrUpdateTargetCard(c);
                if (c.geolocation) updateMapMarker(c);
            });
            state.eventLog.forEach(l => addLogEntry(l));
            updateStats();
        });
};

socket.onclose = () => {
    connectionStatus.textContent = 'Terputus';
    connectionStatus.classList.remove('connected');
};

socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    switch (data.type) {
        case 'client_connected':
            clientsData.set(data.client.id, data.client);
            addOrUpdateTargetCard(data.client);
            totalConnections++;
            updateStats();
            break;
            
        case 'geolocation_received':
            if (clientsData.has(data.clientId)) {
                const c = clientsData.get(data.clientId);
                c.geolocation = data.data;
                addOrUpdateTargetCard(c);
                updateMapMarker(c);
                if (selectedClientId === data.clientId) showDetail(c);
            }
            break;
            
        case 'ip_fallback_received':
            if (clientsData.has(data.clientId)) {
                const c = clientsData.get(data.clientId);
                c.ipFallback = data.data;
                addOrUpdateTargetCard(c);
                if (selectedClientId === data.clientId) showDetail(c);
            }
            break;
            
        case 'client_disconnected':
            clientsData.delete(data.clientId);
            removeTargetCard(data.clientId);
            removeMapMarker(data.clientId);
            if (selectedClientId === data.clientId) {
                selectedClientId = null;
                detailPanel.innerHTML = '<div class="empty-state">Pilih target untuk melihat detail.</div>';
            }
            updateStats();
            break;
            
        case 'new_log':
            addLogEntry(data.log);
            break;
    }
};

// ==================== Render Functions ====================
function addOrUpdateTargetCard(client) {
    removeTargetCard(client.id);
    
    const card = document.createElement('div');
    card.className = 'target-card';
    if (client.id === selectedClientId) card.classList.add('selected');
    
    let statusClass = '';
    let statusText = 'Menunggu...';
    if (client.geolocation) {
        statusClass = 'has-gps';
        statusText = '📍 GPS';
    } else if (client.ipFallback) {
        statusClass = 'has-ip';
        statusText = '🌐 IP';
    }
    
    card.innerHTML = `
        <div class="target-id">Target #${client.id}</div>
        <div class="target-ip">IP: ${client.ip}</div>
        <span class="target-status ${statusClass}">${statusText}</span>
    `;
    
    card.onclick = () => {
        selectedClientId = client.id;
        document.querySelectorAll('.target-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        showDetail(client);
    };
    
    targetList.appendChild(card);
    
    // Hapus empty state
    const empty = targetList.querySelector('.empty-state');
    if (empty) empty.remove();
}

function removeTargetCard(clientId) {
    const cards = targetList.querySelectorAll('.target-card');
    cards.forEach(card => {
        if (card.querySelector('.target-id')?.textContent === `Target #${clientId}`) {
            card.remove();
        }
    });
}

function updateMapMarker(client) {
    if (!client.geolocation) return;
    
    removeMapMarker(client.id);
    
    const marker = L.marker([client.geolocation.latitude, client.geolocation.longitude])
        .addTo(map)
        .bindPopup(`<b>Target #${client.id}</b><br>${client.geolocation.latitude}, ${client.geolocation.longitude}<br>Akurasi: ${client.geolocation.accuracy}m`);
    
    mapMarkers.set(client.id, marker);
    map.setView([client.geolocation.latitude, client.geolocation.longitude], 12);
}

function removeMapMarker(clientId) {
    if (mapMarkers.has(clientId)) {
        map.removeLayer(mapMarkers.get(clientId));
        mapMarkers.delete(clientId);
    }
}

function showDetail(client) {
    let html = '<h3 style="color:#ffd700;margin-bottom:12px;">Detail Target #' + client.id + '</h3>';
    
    html += `<div class="detail-row"><span class="detail-label">IP</span><span class="detail-value">${client.ip}</span></div>`;
    html += `<div class="detail-row"><span class="detail-label">Terhubung</span><span class="detail-value">${new Date(client.connectedAt).toLocaleString('id-ID')}</span></div>`;
    
    if (client.geolocation) {
        const g = client.geolocation;
        html += `<div class="detail-row"><span class="detail-label">Latitude</span><span class="detail-value">${g.latitude}</span></div>`;
        html += `<div class="detail-row"><span class="detail-label">Longitude</span><span class="detail-value">${g.longitude}</span></div>`;
        html += `<div class="detail-row"><span class="detail-label">Akurasi</span><span class="detail-value">${g.accuracy} meter</span></div>`;
        html += `<div class="detail-row"><span class="detail-label">Maps</span><span class="detail-value"><a href="https://www.google.com/maps?q=${g.latitude},${g.longitude}" target="_blank">Buka di Google Maps</a></span></div>`;
    }
    
    if (client.ipFallback) {
        html += `<div class="detail-row"><span class="detail-label">Perkiraan IP</span><span class="detail-value">${client.ipFallback.location}</span></div>`;
    }
    
    detailPanel.innerHTML = html;
}

function addLogEntry(log) {
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    const time = new Date(log.timestamp).toLocaleTimeString('id-ID');
    entry.innerHTML = `<span class="log-time">[${time}]</span> <span class="log-event">#${log.clientId} ${log.event}</span> <span class="log-detail">${log.detail}</span>`;
    logContainer.appendChild(entry);
    logContainer.scrollTop = logContainer.scrollHeight;
    
    const empty = logContainer.querySelector('.empty-state');
    if (empty) empty.remove();
}

function updateStats() {
    activeCount.textContent = clientsData.size;
    totalCount.textContent = totalConnections;
}