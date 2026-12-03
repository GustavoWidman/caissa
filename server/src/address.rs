use std::net::{Ipv6Addr, SocketAddr};

use axum::http::{HeaderMap, HeaderName};

/// The client a request comes from: the address a trusted proxy wrote into `header`, or else the
/// socket's peer, grouped by [`client_of_address`].
pub fn client_of(headers: &HeaderMap, peer: SocketAddr, header: Option<&HeaderName>) -> String {
    let proxied = header
        .and_then(|name| headers.get(name)?.to_str().ok())
        .map(str::trim)
        .filter(|a| !a.is_empty());
    match proxied {
        Some(address) => client_of_address(address),
        None => client_of_address(&peer.ip().to_string()),
    }
}

/// The client an address counts as: an IPv4 address as it is, an IPv6 address as its /56, and
/// an IPv4 address mapped into IPv6 as the IPv4 address. Anything unparsable stays as it is.
///
/// A /56 is the smallest block a provider commonly hands one home or phone, so every address in
/// it is one client.
pub fn client_of_address(address: &str) -> String {
    let lowered = address.trim().to_lowercase();
    let a = lowered.split('%').next().unwrap_or_default();
    if !a.contains(':') {
        return a.to_owned();
    }
    let Ok(ip) = a.parse::<Ipv6Addr>() else {
        return a.to_owned();
    };
    if let Some(v4) = ip.to_ipv4_mapped() {
        return v4.to_string();
    }
    let [a, b, c, d, ..] = ip.segments();
    format!("{a:x}:{b:x}:{c:x}:{:x}::/56", d & 0xff00)
}

#[cfg(test)]
mod tests {
    use super::client_of_address;

    #[test]
    fn names_a_client_by_its_ipv4_address_or_its_ipv6_56() {
        let cases = [
            ("198.51.100.7", "198.51.100.7"),
            ("2001:DB8:1:2:3:4:5:6", "2001:db8:1:0::/56"),
            ("2001:db8:1:2ab:3:4:5:6", "2001:db8:1:200::/56"),
            ("2001:db8::1", "2001:db8:0:0::/56"),
            ("2001:0db8:0001:ff02::", "2001:db8:1:ff00::/56"),
            ("fe80::1%eth0", "fe80:0:0:0::/56"),
            ("::ffff:198.51.100.7", "198.51.100.7"),
            ("64:ff9b::198.51.100.7", "64:ff9b:0:0::/56"),
            ("unknown", "unknown"),
            ("1::2::3", "1::2::3"),
        ];
        for (address, client) in cases {
            assert_eq!(client_of_address(address), client, "{address}");
        }
    }
}
