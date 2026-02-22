import socket
import re

def scan_network(timeout=3):
    """
    Sends SSDP M-SEARCH broadcast to discover UPnP devices on the network.
    Returns a list of dictionaries containing device location URL, Server, and USN.
    """
    msg = \
        'M-SEARCH * HTTP/1.1\r\n' \
        'HOST: 239.255.255.250:1900\r\n' \
        'MAN: "ssdp:discover"\r\n' \
        'MX: {timeout}\r\n' \
        'ST: upnp:rootdevice\r\n' \
        '\r\n'.format(timeout=timeout).encode('utf-8')

    devices = []
    seen_locations = set()
    
    # Set up UDP socket
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.settimeout(timeout)
    
    try:
        sock.sendto(msg, ('239.255.255.250', 1900))
        while True:
            try:
                data, addr = sock.recvfrom(65507)
                response = data.decode('utf-8', errors='ignore')
                
                # Extract LOCATION
                location_match = re.search(r'(?i)LOCATION:\s*(.+)', response)
                server_match = re.search(r'(?i)SERVER:\s*(.+)', response)
                usn_match = re.search(r'(?i)USN:\s*(.+)', response)
                
                if location_match:
                    location = location_match.group(1).strip()
                    server = server_match.group(1).strip() if server_match else "Unknown Server"
                    usn = usn_match.group(1).strip() if usn_match else "Unknown"
                    
                    if location not in seen_locations:
                        seen_locations.add(location)
                        devices.append({
                            "ip": addr[0],
                            "location": location,
                            "server": server,
                            "usn": usn
                        })
            except socket.timeout:
                break
    except Exception as e:
        print(f"SSDP Error: {e}")
    finally:
        sock.close()
        
    return devices
