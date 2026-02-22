# UPnP Management Tools

> 基於 UPnP / SSDP / SOAP 協定的路由器連接埠轉發管理工具。  
> 提供網頁 GUI，可零設定地在區域網路中發現裝置、讀取連接埠對應規則，並動態新增或刪除規則。

---

## 功能概覽

| 功能 | 說明 |
|---|---|
| **SSDP 掃描** | 廣播 M-SEARCH 封包，自動發現區域網路中所有 UPnP 根裝置 |
| **裝置解析** | 下載並解析裝置 XML 描述，顯示廠商、型號、服務清單 |
| **IGD 連接埠管理** | 對路由器的 WANIPConnection / WANPPPConnection 服務發送 SOAP 請求 |
| **新增規則** | 動態建立 TCP/UDP 連接埠轉發，不需進入路由器管理介面 |
| **刪除規則** | 精準移除指定規則，支援二階段確認防止誤刪 |
| **取得外部 IP** | 讀取路由器目前的 WAN 端 IP |
| **響應式 UI** | 支援桌機、平板、手機三種斷點，內建漢堡選單 |

---

## 技術原理

### 一、SSDP 發現階段（`upnp_core/ssdp_scanner.py`）

**SSDP（Simple Service Discovery Protocol）** 是 UPnP 協定棧的第一層，基於 UDP Multicast。

```
Client                     Multicast Group 239.255.255.250:1900
  │                                    │
  │── M-SEARCH * HTTP/1.1 ───────────>│
  │   HOST: 239.255.255.250:1900       │
  │   MAN: "ssdp:discover"             │
  │   MX: 3                            │
  │   ST: upnp:rootdevice              │
  │                                    │
  │<── HTTP/1.1 200 OK ────────────────│  (各裝置單播回應)
  │    LOCATION: http://192.168.x.x/.. │
  │    SERVER: TP-LINK/MiniUPnPd/1.8   │
  │    USN: uuid:xxxx::upnp:rootdevice │
```

實作細節：
- 建立 `AF_INET / SOCK_DGRAM` UDP socket，設定逾時為 `timeout` 秒
- 發送 M-SEARCH 封包至 Multicast 位址 `239.255.255.250:1900`
- 以 `recvfrom(65507)` 迴圈接收回應，直到 `socket.timeout`
- 用 Regex 擷取 `LOCATION`、`SERVER`、`USN` 標頭
- 以 `seen_locations` Set 去重，避免同一裝置多個服務回應重複計算

---

### 二、XML 描述解析階段（`upnp_core/device_parser.py`）

裝置透過 SSDP 回應中的 **LOCATION URL** 提供一份 XML 描述文件：

```xml
<!-- 簡化示意 -->
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>
    <friendlyName>Archer AX55</friendlyName>
    <manufacturer>TP-Link</manufacturer>
    <modelName>Archer AX55</modelName>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>
        <controlURL>/upnp/control/WANIPConn1</controlURL>
      </service>
    </serviceList>
  </device>
</root>
```

實作細節：
- 使用 `requests.get(location_url)` 下載 XML
- 以 `xml.etree.ElementTree` 解析，支援帶 namespace 的標籤查詢
- 遞迴掃描所有 `<device>` 節點尋找 WANIPConnection / WANPPPConnection 服務
- 找到 IGD 服務時記錄 `controlURL` 與 `serviceType`，供後續 SOAP 使用

---

### 三、SOAP 控制階段（`upnp_core/igd_manager.py`）

**SOAP（Simple Object Access Protocol）** 是 UPnP 控制層的通訊協定，以 XML 包裝 HTTP POST。

#### 3-1 取得外部 IP（GetExternalIPAddress）

```http
POST /upnp/control/WANIPConn1 HTTP/1.1
Host: 192.168.0.1:1900
Content-Type: text/xml; charset="utf-8"
SOAPAction: "urn:schemas-upnp-org:service:WANIPConnection:1#GetExternalIPAddress"

<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <u:GetExternalIPAddress xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1"/>
  </s:Body>
</s:Envelope>
```

路由器回應包含 `<NewExternalIPAddress>1.2.3.4</NewExternalIPAddress>`。

#### 3-2 新增連接埠對應（AddPortMapping）

```xml
<u:AddPortMapping xmlns:u="...WANIPConnection:1">
  <NewRemoteHost></NewRemoteHost>
  <NewExternalPort>25565</NewExternalPort>
  <NewProtocol>TCP</NewProtocol>
  <NewInternalPort>25565</NewInternalPort>
  <NewInternalClient>192.168.0.100</NewInternalClient>
  <NewEnabled>1</NewEnabled>
  <NewPortMappingDescription>Minecraft</NewPortMappingDescription>
  <NewLeaseDuration>0</NewLeaseDuration>
</u:AddPortMapping>
```

#### 3-3 刪除連接埠對應（DeletePortMapping）

```xml
<u:DeletePortMapping xmlns:u="...WANIPConnection:1">
  <NewRemoteHost></NewRemoteHost>
  <NewExternalPort>25565</NewExternalPort>
  <NewProtocol>TCP</NewProtocol>
</u:DeletePortMapping>
```

#### 3-4 SOAP 錯誤處理

路由器回傳 SOAP Fault 時，程式解析 `<errorCode>` 並轉為人類可讀的訊息：

| UPnP 錯誤碼 | 說明 |
|---|---|
| 718 | 連接埠已被其他規則佔用 |
| 725 | 路由器的 Secure Mode 拒絕非本機 IP 的請求 |
| 713 | 指定的連接埠對應索引超出範圍（用於列舉終止判斷） |
| 501 | Action 未實作（舊型路由器韌體限制） |

---

### 四、前端架構（`static/` + `templates/`）

- **單頁應用（SPA）**：所有 view 以 CSS `display:none/flex` 切換，不重新載入頁面
- **Fetch API**：所有與後端的通訊使用 `fetch()` 非同步完成
- **設計系統**：CSS Custom Properties 管理色彩、間距、字型
- **響應式設計（RWD）**：三個斷點（`<900px` 平板、`<600px` 手機、`<400px` 極小螢幕）
- **無框架**：完全 Vanilla JS + CSS，不依賴任何 npm 套件，可完全離線運作

---

## 專案結構

```
UPNP_Tools/
├── app.py                  # Flask 伺服器：REST API + 靜態檔案服務 + PyInstaller 入口
├── requirements.txt        # Python 依賴套件
├── upnp_core/
│   ├── __init__.py
│   ├── ssdp_scanner.py     # SSDP M-SEARCH 廣播與回應解析
│   ├── device_parser.py    # HTTP GET + XML 裝置描述解析
│   └── igd_manager.py      # SOAP 請求建構、發送與回應解析
├── static/
│   ├── css/style.css       # 設計系統、UI 元件、RWD 媒體查詢
│   └── js/main.js          # 前端控制器（DOM 操作、API 呼叫、狀態管理）
└── templates/
    └── index.html          # SPA 骨架 HTML
```

---

## 環境需求

- Python **3.8+**
- 區域網路路由器需開啟 **UPnP** 功能（通常在路由器管理介面的「進階設定」中）
- 作業系統：Windows / macOS / Linux

---

## 開發環境安裝

```bash
# 建立虛擬環境
python -m venv .venv

# 啟動虛擬環境
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

# 安裝依賴
pip install -r requirements.txt

# 啟動開發伺服器（含 hot-reload）
python app.py
```

開啟瀏覽器前往 `http://127.0.0.1:5000`

---

## REST API 參考

| Method | Endpoint | 說明 |
|---|---|---|
| `GET` | `/api/scan` | 掃描區域網路，回傳裝置清單 |
| `POST` | `/api/device_info` | 解析指定 LOCATION URL 的裝置 XML |
| `POST` | `/api/igd/external_ip` | 取得路由器外部 IP |
| `POST` | `/api/igd/mappings` | 列舉所有連接埠對應規則 |
| `POST` | `/api/igd/add_mapping` | 新增連接埠轉發規則 |
| `POST` | `/api/igd/delete_mapping` | 刪除指定連接埠轉發規則 |
| `GET` | `/api/local_ip` | 取得本機在區域網路中的 IP |

---

## 編譯打包為獨立執行檔（.exe）

不需要安裝 Python 即可在 Windows 上直接執行。

### 步驟

```bash
# 安裝 PyInstaller（在虛擬環境中）
pip install pyinstaller

# 執行打包指令（在專案根目錄）
pyinstaller --onefile --noconsole --name "UPnP_Tools" ^
  --add-data "templates;templates" ^
  --add-data "static;static" ^
  --add-data "upnp_core;upnp_core" ^
  app.py

# 輸出位置
# dist\UPnP_Tools.exe  （約 12 MB）
```

### 參數說明

| 參數 | 說明 |
|---|---|
| `--onefile` | 將所有依賴打包成單一 .exe，無需額外資料夾 |
| `--noconsole` | 不顯示 cmd 視窗（Windows 無 console 模式） |
| `--name "UPnP_Tools"` | 輸出檔名 |
| `--add-data "src;dst"` | 將資料夾隨程式一起打包（Windows 用 `;` 分隔，Linux/macOS 用 `:`） |

### 執行行為

雙擊 `UPnP_Tools.exe` 後：
1. Flask 伺服器在背景以 `port 5000` 啟動（無 debug / hot-reload）
2. 約 1 秒後自動在預設瀏覽器開啟 `http://127.0.0.1:5000`
3. Log 寫入 .exe 同目錄下的 `server_log.txt`

> **注意**：首次執行時 Windows Defender 防火牆可能詢問網路存取權限，請選擇「允許」，否則 SSDP UDP 廣播無法傳送至區域網路。

---

## 常見問題

**Q: 掃描結果為空？**  
A: 確認路由器已開啟 UPnP 功能。某些路由器在「進階 > NAT > UPnP」中設定。

**Q: 新增規則時出現錯誤 718？**  
A: 該連接埠已有規則佔用，請先刪除舊規則或換一個連接埠號。

**Q: 新增規則時出現錯誤 725？**  
A: 路由器啟用了 Secure Mode，僅允許請求方 IP 與 Internal Client IP 相同。請使用「Use My IP」填入本機 IP。

**Q: .exe 被防毒軟體誤判？**  
A: PyInstaller 打包的執行檔結構常觸發啟發式掃描。將 `dist` 資料夾加入白名單，或改用開發模式執行（`python app.py`）。

---

## 授權

MIT License
