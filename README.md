<div align="center">

# UPnP Management Tools

**A zero-dependency, browser-based dashboard for discovering and managing UPnP devices and port forwarding rules on your local network.**

[![Python](https://img.shields.io/badge/Python-3.8%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![Flask](https://img.shields.io/badge/Flask-3.0-000000?style=flat-square&logo=flask)](https://flask.palletsprojects.com)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![Frontend](https://img.shields.io/badge/Frontend-Vanilla%20JS%20%2B%20CSS-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](static/)

[Features](#features) · [How It Works](#how-it-works) · [Getting Started](#getting-started) · [API Reference](#api-reference) · [Building](#building-a-standalone-executable) · [Troubleshooting
](#troubleshooting)
</div>

---

## Overview

UPnP Tools is a lightweight, self-contained web application that implements the full **UPnP/SSDP/SOAP protocol stack** in pure Python. It exposes a clean REST API consumed by a responsive single-page frontend, letting you:

- Discover all UPnP-enabled devices on your LAN in seconds
- Inspect detailed device descriptions (manufacturer, model, services)
- View, add, and delete port forwarding rules on your router — without ever touching its admin panel
- Run as a portable single-file `.exe` with no runtime dependencies

---

## Features

| Feature                          | Description                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| **SSDP Network Scanning**  | Sends UDP multicast M-SEARCH packets and collects device advertisements in real time              |
| **Device XML Parsing**     | Downloads and parses UPnP device description documents to extract services and control URLs       |
| **IGD Port Management**    | Full CRUD interface for `WANIPConnection` / `WANPPPConnection` port mapping entries           |
| **External IP Retrieval**  | Queries the router's current WAN IP via the `GetExternalIPAddress` SOAP action                  |
| **Robust Error Handling**  | Translates UPnP SOAP fault codes (718, 725, 713 …) into actionable user messages                 |
| **Responsive UI**          | Three-breakpoint RWD layout with hamburger navigation, custom scrollbars, and toast notifications |
| **Single-file Executable** | Ships as a standalone `.exe` (~12 MB) built with PyInstaller — zero install required           |

---

## How It Works

UPnP Tools implements three interoperating protocol phases as defined by the [UPnP Device Architecture 1.1](https://upnp.org/specs/arch/UPnP-arch-DeviceArchitecture-v1.1.pdf) specification.

### Phase 1 — Discovery (SSDP)

**Simple Service Discovery Protocol (SSDP)** enables devices to advertise and discover services without prior knowledge of each other. UPnP Tools initiates discovery by sending an `M-SEARCH` multicast request:

```
Client                                  Multicast Group 239.255.255.250:1900
  │                                                │
  │─── M-SEARCH * HTTP/1.1 ─────────────────────►│
  │    HOST: 239.255.255.250:1900                  │
  │    MAN: "ssdp:discover"                        │
  │    MX: 3                  (max wait seconds)   │
  │    ST: upnp:rootdevice    (search target)      │
  │                                                │
  │◄── HTTP/1.1 200 OK ─────────────── (unicast) ─│  per device
  │    LOCATION: http://192.168.1.1:1900/desc.xml  │
  │    SERVER:   TP-LINK/MiniUPnPd/1.8             │
  │    USN:      uuid:xxxx::upnp:rootdevice        │
```

**Implementation** (`upnp_core/ssdp_scanner.py`):

- Binds a raw `AF_INET / SOCK_DGRAM` UDP socket
- Broadcasts the M-SEARCH datagram to `239.255.255.250:1900`
- Collects unicast responses with `recvfrom(65507)` until `socket.timeout`
- Extracts `LOCATION`, `SERVER`, and `USN` headers via regex
- Deduplicates by `LOCATION` URL to prevent counting the same device multiple times

---

### Phase 2 — Description (XML Parsing)

Each device's M-SEARCH response contains a `LOCATION` URL pointing to its **Device Description Document** — an XML file that fully describes the device and all its embedded services.

```xml
<!-- Simplified device description document -->
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>
    <friendlyName>Archer AX55</friendlyName>
    <manufacturer>TP-Link</manufacturer>
    <modelName>Archer AX55</modelName>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:WANIPConn1</serviceId>
        <controlURL>/upnp/control/WANIPConn1</controlURL>
        <SCPDURL>/upnp/WANIPConn1.xml</SCPDURL>
      </service>
    </serviceList>
  </device>
</root>
```

**Implementation** (`upnp_core/device_parser.py`):

- Fetches the XML document via `requests.get(location_url)`
- Parses the document with `xml.etree.ElementTree`, handling UPnP namespace prefixes
- Recursively traverses all `<device>` nodes to find embedded services
- Identifies **Internet Gateway Devices (IGDs)** by matching `WANIPConnection` or `WANPPPConnection` service types
- Returns structured metadata including the `controlURL` needed for SOAP calls

---

### Phase 3 — Control (SOAP over HTTP)

UPnP control actions are sent as **SOAP (Simple Object Access Protocol)** envelopes over HTTP POST. The `controlURL` discovered in Phase 2 is the target endpoint.

#### GetExternalIPAddress

```http
POST /upnp/control/WANIPConn1 HTTP/1.1
Content-Type: text/xml; charset="utf-8"
SOAPAction: "urn:schemas-upnp-org:service:WANIPConnection:1#GetExternalIPAddress"

<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"
            s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:GetExternalIPAddress
        xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1"/>
  </s:Body>
</s:Envelope>
```

#### AddPortMapping

```xml
<u:AddPortMapping xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1">
  <NewRemoteHost></NewRemoteHost>
  <NewExternalPort>25565</NewExternalPort>
  <NewProtocol>TCP</NewProtocol>
  <NewInternalPort>25565</NewInternalPort>
  <NewInternalClient>192.168.1.100</NewInternalClient>
  <NewEnabled>1</NewEnabled>
  <NewPortMappingDescription>Minecraft Server</NewPortMappingDescription>
  <NewLeaseDuration>0</NewLeaseDuration>       <!-- 0 = permanent -->
</u:AddPortMapping>
```

#### DeletePortMapping

```xml
<u:DeletePortMapping xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1">
  <NewRemoteHost></NewRemoteHost>
  <NewExternalPort>25565</NewExternalPort>
  <NewProtocol>TCP</NewProtocol>
</u:DeletePortMapping>
```

#### SOAP Error Codes

When an action fails, the router returns a `SOAP Fault` with a UPnP-specific error code:

| Code    | Constant                             | Meaning                                                                      |
| ------- | ------------------------------------ | ---------------------------------------------------------------------------- |
| `718` | `ConflictInMappingEntry`           | The external port is already in use by another rule                          |
| `725` | `OnlyPermanentLeasesSupported`     | Timed leases not supported; use `LeaseDuration=0`                          |
| `727` | `ExternalPortOnlySupportsWildcard` | Router's Secure Mode requires `RemoteHost` to be the caller's IP           |
| `713` | `SpecifiedArrayIndexInvalid`       | Enumeration index out of range — used as the sentinel to stop listing rules |
| `501` | `ActionNotImplemented`             | The action exists in the spec but is not supported by this firmware          |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Browser (SPA)                         │
│  ┌──────────┐   ┌────────────┐   ┌──────────────────────┐  │
│  │ index.html│   │  main.js   │   │     style.css        │  │
│  │  (HTML5) │   │ (Vanilla JS│   │  (Design System +    │  │
│  │  skeleton│   │  SPA ctrl) │   │   RWD breakpoints)   │  │
│  └──────────┘   └─────┬──────┘   └──────────────────────┘  │
└────────────────────────┼────────────────────────────────────┘
                         │  Fetch API (JSON REST)
┌────────────────────────▼────────────────────────────────────┐
│                   Flask REST API (app.py)                    │
│  GET  /api/scan              POST /api/device_info           │
│  POST /api/igd/external_ip   POST /api/igd/mappings          │
│  POST /api/igd/add_mapping   POST /api/igd/delete_mapping    │
│  GET  /api/local_ip                                          │
└──────┬──────────────────────────┬───────────────────────────┘
       │                          │
┌──────▼──────────┐    ┌──────────▼──────┐
│  ssdp_scanner   │    │  device_parser  │
│  UDP Multicast  │    │  HTTP GET + XML │
│  M-SEARCH/1900  │    │  ElementTree    │
└─────────────────┘    └────────┬────────┘
                                │  controlURL
                       ┌────────▼────────┐
                       │  igd_manager    │
                       │  SOAP over HTTP │
                       │  WANIPConnection│
                       └─────────────────┘
```

### Project Structure

```
UPNP_Tools/
├── app.py                   # Flask entry point, REST routes, PyInstaller compat
├── requirements.txt         # Runtime dependencies (Flask, requests)
├── upnp_core/
│   ├── __init__.py
│   ├── ssdp_scanner.py      # UDP multicast M-SEARCH + response parsing
│   ├── device_parser.py     # HTTP fetch + UPnP XML description parser
│   └── igd_manager.py       # SOAP envelope builder, sender, and fault parser
├── static/
│   ├── css/style.css        # CSS design tokens, components, RWD media queries
│   └── js/main.js           # SPA controller — DOM, API calls, state management
└── templates/
    └── index.html           # Application shell (single-page)
```

---

## Getting Started

### Prerequisites

- Python **3.8** or later
- A router with **UPnP enabled** (usually found under Advanced → NAT → UPnP)
- Windows, macOS, or Linux

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/upnp-tools.git
cd upnp-tools

# Create and activate a virtual environment
python -m venv .venv

# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### Running (Development)

```bash
python app.py
```

The development server starts on `http://127.0.0.1:5000` with hot-reload enabled.

> **Note:** On Windows, run as **Administrator** if the UDP socket fails to bind, or allow Python through the Windows Firewall when prompted.

---

## API Reference

All endpoints accept and return `application/json`.

### `GET /api/scan`

Broadcasts an SSDP M-SEARCH and returns discovered UPnP root devices.

**Query Parameters**

| Parameter   | Type    | Default | Description                   |
| ----------- | ------- | ------- | ----------------------------- |
| `timeout` | integer | `3`   | UDP socket timeout in seconds |

**Response**

```json
{
  "status": "success",
  "devices": [
    {
      "ip": "192.168.1.1",
      "location": "http://192.168.1.1:1900/desc.xml",
      "server": "TP-LINK/TP-LINK UPnP/1.1 MiniUPnPd/1.8",
      "usn": "uuid:a746a09e-3547-4527-b221-172fb06b9727::upnp:rootdevice"
    }
  ]
}
```

---

### `POST /api/device_info`

Downloads and parses a device XML description document.

**Request Body**

```json
{ "location": "http://192.168.1.1:1900/desc.xml" }
```

**Response**

```json
{
  "status": "success",
  "device": {
    "friendly_name": "Archer AX55",
    "manufacturer": "TP-Link",
    "model_name": "Archer AX55",
    "device_type": "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
    "services": ["WANIPConnection:1", "WANCommonInterfaceConfig:1"],
    "igd_control_url": "http://192.168.1.1:1900/upnp/control/WANIPConn1",
    "igd_service_type": "urn:schemas-upnp-org:service:WANIPConnection:1"
  }
}
```

---

### `POST /api/igd/external_ip`

Retrieves the router's current WAN IP address.

**Request Body**

```json
{
  "control_url": "http://192.168.1.1:1900/upnp/control/WANIPConn1",
  "service_type": "urn:schemas-upnp-org:service:WANIPConnection:1"
}
```

---

### `POST /api/igd/mappings`

Returns all active port mapping rules.

---

### `POST /api/igd/add_mapping`

Creates a new port forwarding rule.

**Request Body**

```json
{
  "control_url": "...",
  "service_type": "...",
  "external_port": 25565,
  "internal_port": 25565,
  "internal_client": "192.168.1.100",
  "protocol": "TCP",
  "description": "Minecraft Server"
}
```

---

### `POST /api/igd/delete_mapping`

Removes an existing port forwarding rule by external port and protocol.

---

### `GET /api/local_ip`

Returns the machine's primary local network IP address (useful for the "Use My IP" form auto-fill).

---

## Building a Standalone Executable

Ship UPnP Tools as a portable `.exe` (Windows) using [PyInstaller](https://pyinstaller.org). The resulting binary bundles the Python interpreter, Flask, and all static assets — no installation required on the target machine.

### Prerequisites

```bash
pip install pyinstaller
```

### Build Command

```bash
# Windows (PowerShell / CMD)
pyinstaller --onefile --noconsole --name "UPnP_Tools" ^
  --add-data "templates;templates" ^
  --add-data "static;static" ^
  --add-data "upnp_core;upnp_core" ^
  app.py

# macOS / Linux
pyinstaller --onefile --name "UPnP_Tools" \
  --add-data "templates:templates" \
  --add-data "static:static" \
  --add-data "upnp_core:upnp_core" \
  app.py
```

### Flag Reference

| Flag                     | Purpose                                                        |
| ------------------------ | -------------------------------------------------------------- |
| `--onefile`            | Bundle everything into a single executable (~12 MB on Windows) |
| `--noconsole`          | Suppress the cmd/terminal window on Windows (Windows only)     |
| `--name`               | Output filename without extension                              |
| `--add-data "src;dst"` | Include non-Python assets. Windows uses `;`, Unix uses `:` |

### Output

```
dist/
└── UPnP_Tools.exe     # Portable executable — copy anywhere and run
```

### Frozen Execution Behavior

When launched as an `.exe`, the application:

1. Starts the Flask server internally on `127.0.0.1:5000` with debug and hot-reload disabled
2. Suppresses the werkzeug startup banner
3. Opens the system's default browser at `http://127.0.0.1:5000` after ~1 second
4. Writes runtime logs to `server_log.txt` adjacent to the executable

> UPnP Tools uses `sys._MEIPASS` to resolve bundled file paths at runtime, ensuring Flask's template and static file serving works correctly from the extracted temp directory.

---

## Troubleshooting

### Scan returns no devices

- Verify that UPnP is **enabled on your router** (typically Advanced → NAT → UPnP or similar)
- Ensure your machine and router are on the **same subnet**
- Windows Firewall may block outbound UDP — allow Python or the `.exe` through the firewall when prompted
- Some managed switches or Wi-Fi APs block multicast traffic; try connecting via Ethernet

### Error 718 — ConflictInMappingEntry

The external port you specified is already mapped to another device or rule. Either delete the existing rule first, or use a different external port number.

### Error 725 / 727 — Secure Mode Rejection

Your router has **Secure Mode** enabled, which enforces that the IGD control request originates from the same IP as `NewInternalClient`. Click **"Use My IP"** in the form to auto-fill your local IP address, or disable Secure Mode in your router's UPnP settings.

### Antivirus flags the .exe

PyInstaller executables use a self-extracting archive pattern that some heuristic scanners flag as suspicious. The application contains no malicious code. Add the `dist\` folder to your antivirus exclusion list, or build the executable yourself from source.

### Port 5000 already in use

Another process is using port 5000. In `app.py`, change `PORT = 5000` to any available port (e.g. `PORT = 5001`) and rebuild.

---

## Contributing

Contributions are welcome! Please open an issue to discuss major changes before submitting a pull request.

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature-name`
3. Commit your changes: `git commit -m 'feat: add your feature'`
4. Push to the branch: `git push origin feature/your-feature-name`
5. Open a Pull Request

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

<div align="center">

Made with ❤️ using Python + Flask + Vanilla JS

</div>
