import logging
import os
import sys
import socket
import threading
import webbrowser

# ── Resource-path helper ──────────────────────────────────────────────────────
# When packaged with PyInstaller (--onefile), all bundled data lives in the
# temp directory that PyInstaller unpacks to (sys._MEIPASS).  In normal dev
# mode it is just the directory that contains this file.
def resource_path(relative: str) -> str:
    """Return absolute path to a resource, works for dev and PyInstaller."""
    base = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, relative)

# ── Logging ───────────────────────────────────────────────────────────────────
_is_frozen = getattr(sys, 'frozen', False)
# In frozen .exe mode, log to console only (hidden by --noconsole = no file).
# In dev mode, also write server_log.txt next to app.py.
_handlers: list = [logging.StreamHandler()]
if not _is_frozen:
    _log_dir = os.path.dirname(os.path.abspath(__file__))
    _handlers.append(
        logging.FileHandler(os.path.join(_log_dir, 'server_log.txt'), encoding='utf-8')
    )
logging.basicConfig(
    level=logging.DEBUG,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=_handlers,
)


from flask import Flask, jsonify, request, render_template
from upnp_core.ssdp_scanner import scan_network
from upnp_core.device_parser import parse_device
from upnp_core.igd_manager import get_external_ip, add_port_mapping, delete_port_mapping, get_port_mappings

# ── Flask app ─────────────────────────────────────────────────────────────────
app = Flask(
    __name__,
    template_folder=resource_path('templates'),
    static_folder=resource_path('static'),
)

# ── Routes ────────────────────────────────────────────────────────────────────
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/scan', methods=['GET'])
def api_scan():
    """Scans the network for UPnP root devices and returns basic info."""
    timeout = int(request.args.get('timeout', 3))
    devices = scan_network(timeout=timeout)
    return jsonify({"status": "success", "devices": devices})

@app.route('/api/device_info', methods=['POST'])
def api_device_info():
    """Fetches and parses the full device XML."""
    data = request.json
    location_url = data.get('location')
    if not location_url:
        return jsonify({"status": "error", "message": "Location URL is required"}), 400
    device_info = parse_device(location_url)
    if device_info:
        return jsonify({"status": "success", "device": device_info})
    return jsonify({"status": "error", "message": "Failed to parse device"}), 500

@app.route('/api/igd/external_ip', methods=['POST'])
def api_igd_external_ip():
    data = request.json
    control_url = data.get('control_url')
    service_type = data.get('service_type')
    if not control_url or not service_type:
        return jsonify({"status": "error", "message": "Missing control_url or service_type"}), 400
    ip = get_external_ip(control_url, service_type)
    if ip:
        return jsonify({"status": "success", "external_ip": ip})
    return jsonify({"status": "error", "message": "Could not retrieve IP"}), 500

@app.route('/api/igd/mappings', methods=['POST'])
def api_igd_mappings():
    data = request.json
    control_url = data.get('control_url')
    service_type = data.get('service_type')
    if not control_url or not service_type:
        return jsonify({"status": "error", "message": "Missing control_url or service_type"}), 400
    mappings = get_port_mappings(control_url, service_type)
    return jsonify({"status": "success", "mappings": mappings})

@app.route('/api/igd/add_mapping', methods=['POST'])
def api_igd_add_mapping():
    data = request.json
    control_url = data.get('control_url')
    service_type = data.get('service_type')
    ext_port   = data.get('external_port')
    int_port   = data.get('internal_port')
    client_ip  = data.get('internal_client')
    protocol   = data.get('protocol', 'TCP')
    desc       = data.get('description', 'UPNP_Tools')
    if not all([control_url, service_type, ext_port, int_port, client_ip]):
        return jsonify({"status": "error", "message": "Missing required parameters"}), 400
    result = add_port_mapping(control_url, service_type, ext_port, protocol, int_port, client_ip, desc)
    if result.get("success"):
        return jsonify({"status": "success", "message": "Port mapping added"})
    return jsonify({"status": "error", "message": result.get("message", "Unknown error")}), 500

@app.route('/api/igd/delete_mapping', methods=['POST'])
def api_igd_delete_mapping():
    data = request.json
    control_url = data.get('control_url')
    service_type = data.get('service_type')
    ext_port    = data.get('external_port')
    protocol    = data.get('protocol', 'TCP')
    if not all([control_url, service_type, ext_port]):
        return jsonify({"status": "error", "message": "Missing required parameters"}), 400
    success = delete_port_mapping(control_url, service_type, ext_port, protocol)
    if success:
        return jsonify({"status": "success", "message": "Port mapping deleted"})
    return jsonify({"status": "error", "message": "Failed to delete port mapping"}), 500

@app.route('/api/local_ip', methods=['GET'])
def api_local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return jsonify({"status": "success", "ip": ip})

@app.route('/api/shutdown', methods=['POST'])
def api_shutdown():
    """Shuts down the entire server process tree (works in dev + frozen mode)."""
    def _stop():
        import time, signal, subprocess
        time.sleep(0.4)   # let the JSON response reach the browser first
        pid = os.getpid()
        if sys.platform == 'win32':
            # taskkill /T kills the whole process tree, taking the reloader with it
            subprocess.Popen(
                ['taskkill', '/F', '/T', '/PID', str(pid)],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            )
        else:
            os.killpg(os.getpgid(pid), signal.SIGKILL)
    threading.Thread(target=_stop, daemon=True).start()
    return jsonify({"status": "success", "message": "Shutting down…"})



# ── Entry point ───────────────────────────────────────────────────────────────
if __name__ == '__main__':
    PORT = 5000
    is_frozen = getattr(sys, 'frozen', False)   # True when running as .exe

    if is_frozen:
        # Production mode: no debug, no reloader, open browser automatically.
        def _open_browser():
            import time
            time.sleep(0.9)   # Give Flask time to start
            webbrowser.open(f'http://127.0.0.1:{PORT}')

        t = threading.Thread(target=_open_browser, daemon=True)
        t.start()

        # Suppress werkzeug startup banner in the frozen .exe
        log = logging.getLogger('werkzeug')
        log.setLevel(logging.ERROR)

        app.run(debug=False, use_reloader=False, host='127.0.0.1', port=PORT)
    else:
        # Dev mode: full debug with hot-reload.
        app.run(debug=True, host='0.0.0.0', port=PORT)

