import requests
import xml.etree.ElementTree as ET
from urllib.parse import urlparse, urljoin

def strip_namespace(tag):
    if tag.startswith('{'):
        return tag.split('}', 1)[1]
    return tag

def parse_device(location_url):
    """
    Downloads the device XML description from the location URL
    and extracts basic info and services.
    """
    try:
        response = requests.get(location_url, timeout=5)
        response.raise_for_status()
        
        root = ET.fromstring(response.text)
        
        ns = ""
        if root.tag.startswith('{'):
            ns = root.tag.split('}')[0] + '}'
            
        device_node = root.find(f'{ns}device')
        if device_node is None:
            return None
            
        # Extract basic info
        info = {
            "friendly_name": _get_text(device_node, f'{ns}friendlyName', "Unknown Device"),
            "manufacturer": _get_text(device_node, f'{ns}manufacturer', "Unknown Manufacturer"),
            "model_name": _get_text(device_node, f'{ns}modelName', "Unknown Model"),
            "device_type": _get_text(device_node, f'{ns}deviceType', "Unknown Type"),
            "base_url": location_url, # Default base URL is the XML location
            "services": [],
            "igd_control_url": None,
            "igd_service_type": None
        }
        
        # Check for URLBase tag
        url_base_node = root.find(f'{ns}URLBase')
        if url_base_node is not None and url_base_node.text:
            info["base_url"] = str(url_base_node.text).strip()
            
        parsed_base = urlparse(str(info["base_url"]))
        base_host = f"{parsed_base.scheme}://{parsed_base.netloc}"
        
        # Recursively find all serviceList nodes (can be within embedded devices)
        for service_list in device_node.iter(f'{ns}serviceList'):
            for service in service_list.findall(f'{ns}service'):
                service_type = _get_text(service, f'{ns}serviceType')
                control_url_raw = _get_text(service, f'{ns}controlURL')
                
                if service_type and control_url_raw:
                    # Resolve relative URLs
                    full_control_url = urljoin(base_host, control_url_raw)
                    info["services"].append({
                        "service_type": service_type,
                        "control_url": full_control_url
                    })
                    
                    # Identify if this is the critical WAN connection service for IGDS
                    if "WANIPConnection" in service_type or "WANPPPConnection" in service_type:
                        info["igd_control_url"] = full_control_url
                        info["igd_service_type"] = service_type
        
        return info
        
    except Exception as e:
        print(f"Error parsing device XML {location_url}: {e}")
        return None

def _get_text(node, tag, default=""):
    child = node.find(tag)
    return child.text.strip() if child is not None and child.text else default
