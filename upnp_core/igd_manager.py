import requests
import xml.etree.ElementTree as ET
import logging

logger = logging.getLogger(__name__)

# Common UPnP namespaces
NS = {
    's': 'http://schemas.xmlsoap.org/soap/envelope/'
}

def send_soap_request(control_url, service_type, action_name, args=None, raise_on_error=False):
    """
    Sends a generic SOAP POST request to a given control_url.
    args should be a dict of arguments for the action.
    """
    if args is None:
        args = {}
        
    soap_body = f'<u:{action_name} xmlns:u="{service_type}">'
    for k, v in args.items():
        soap_body += f'<{k}>{v}</{k}>'
    soap_body += f'</u:{action_name}>'

    envelope = f"""<?xml version="1.0"?>
    <s:Envelope xmlns:s="{NS['s']}" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
      <s:Body>
        {soap_body}
      </s:Body>
    </s:Envelope>"""

    headers = {
        'SOAPAction': f'"{service_type}#{action_name}"',
        'Content-Type': 'text/xml; charset="utf-8"'
    }
    
    logger.debug(f"Sending SOAP Request to {control_url}")
    logger.debug(f"Headers: {headers}")
    logger.debug(f"Payload:\n{envelope}")

    try:
        response = requests.post(control_url, data=envelope, headers=headers, timeout=5)
        logger.debug(f"Response Status: {response.status_code}")
        logger.debug(f"Response Body:\n{response.text}")
        response.raise_for_status()
        return response.text
    except requests.exceptions.RequestException as e:
        logger.error(f"SOAP Error for {action_name}: {e}")
        error_msg = str(e)
        if hasattr(e, 'response') and e.response is not None:
            # Try to parse UPnP fault code
            try:
                err_root = ET.fromstring(e.response.text)
                for elem in err_root.iter():
                    if elem.tag.endswith('UPnPError'):
                        code = ""
                        desc = ""
                        for child in elem:
                            if child.tag.endswith('errorCode'): code = child.text or ""
                            if child.tag.endswith('errorDescription'): desc = child.text or ""
                        if code or desc:
                            if code == '718':
                                desc = str(desc) + " (Port in use OR Router Secure Mode blocks mapping to a different IP)"
                            
                            error_msg = f"UPnPError {code}: {desc}"
                            
                            # Do not log to error level if it's the expected "End of Array" 713 Error
                            if code == '713' and action_name == 'GetGenericPortMappingEntry':
                                logger.debug(f"Reached end of port mapping list (Error 713).")
                            else:
                                logger.error(f"Error Response Body: {e.response.text}")
                                
                            break
            except Exception:
                logger.error(f"Error Response Body: {e.response.text}")
                
        if raise_on_error:
            # Re-raise standard exceptions or UPnP errors that aren't 713 when fetching lists
            if action_name == 'GetGenericPortMappingEntry' and "UPnPError 713" in error_msg:
                return None
            raise Exception(error_msg)
            
        # For non-raising calls, if it's GetGenericPortMappingEntry and 713, just silently return None (expected end of array)
        if action_name == 'GetGenericPortMappingEntry' and "UPnPError 713" in error_msg:
            return None
            
        return None

def get_external_ip(control_url, service_type):
    """Retrieves the external IP address from the router."""
    response = send_soap_request(control_url, service_type, "GetExternalIPAddress")
    if not response:
        return None
        
    try:
        root = ET.fromstring(response)
        # Find NewExternalIPAddress tag ignoring namespace for simplicity
        for elem in root.iter():
            if 'NewExternalIPAddress' in elem.tag:
                return elem.text
    except Exception as e:
        print(f"Error parsing GetExternalIPAddress: {e}")
    return None

def add_port_mapping(control_url, service_type, ext_port, protocol, int_port, client_ip, desc="UPNP_Tools", ext_host="", enabled="1", lease="0"):
    """Adds a port mapping rule to the router."""
    args = {
        "NewRemoteHost": ext_host,
        "NewExternalPort": ext_port,
        "NewProtocol": protocol,
        "NewInternalPort": int_port,
        "NewInternalClient": client_ip,
        "NewEnabled": enabled,
        "NewPortMappingDescription": desc,
        "NewLeaseDuration": lease
    }
    try:
        response = send_soap_request(control_url, service_type, "AddPortMapping", args, raise_on_error=True)
        return {"success": True}
    except Exception as e:
        return {"success": False, "message": str(e)}

def delete_port_mapping(control_url, service_type, ext_port, protocol, ext_host=""):
    """Deletes a port mapping rule from the router."""
    args = {
        "NewRemoteHost": ext_host,
        "NewExternalPort": ext_port,
        "NewProtocol": protocol
    }
    response = send_soap_request(control_url, service_type, "DeletePortMapping", args)
    return response is not None

def get_port_mappings(control_url, service_type):
    """Retrieves all active port mappings from the router by iterating with GetGenericPortMappingEntry."""
    mappings = []
    index: int = 0
    
    while True:
        args = {"NewPortMappingIndex": str(index)}
        response = send_soap_request(control_url, service_type, "GetGenericPortMappingEntry", args)
        
        # If response is None, it typically means we reached the end of the list (HTTP 500 from the router)
        if not response:
            break
            
        try:
            root = ET.fromstring(response)
            entry = {}
            for elem in root.iter():
                tag_name = elem.tag.split('}')[-1] # Remove namespace
                if tag_name.startswith("New"):
                    entry[tag_name] = elem.text or ""
            
            if entry:
                mappings.append(entry)
        except Exception as e:
            print(f"Error parsing mapping entry index {index}: {e}")
            break
            
        index += 1
        
    return mappings
