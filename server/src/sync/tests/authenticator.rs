//! A software authenticator, as a password manager without `prf` is to the server: it makes a
//! credential with a "none" attestation and signs assertions, with every field a test may want
//! wrong left open to change.

use std::collections::BTreeMap;

use p256::ecdsa::{Signature as EcSignature, SigningKey as EcKey, signature::Signer};
use rsa::pkcs1v15::SigningKey as RsaKey;
use rsa::pkcs8::DecodePrivateKey;
use rsa::signature::SignatureEncoding;
use rsa::traits::PublicKeyParts;
use serde_cbor_2::Value as Cbor;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::super::encode;

/// User present.
pub const UP: u8 = 0x01;
/// User verified.
pub const UV: u8 = 0x04;
/// Attested credential data follows.
const AT: u8 = 0x40;

/// A fixed RSA key, since making a 2048-bit one in a debug build takes seconds.
const RS256: &str = r"-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQCwPiQpgUKgiWoV
sN4t7mQ9LeLiFIE23hBALifC1ZFPW516fpn59H0F4s0WuE+j17AQvf63EaryGES3
qJqP0K/UUcjWup7SnzewwVClZfJJ7cjLDceaBf8WfFGfSzqJ8HtqNR2Z/wMFMvTD
034ibL64SZWqpF8Lit9LPvJri6aDP2Q5zmINv3utnkSmvkLGVCD0qmqJH++kkVSM
1lIH0oRMRRvMvb0QFttr2eBfgMlMl6+/BnlEfDLHvWsEPMwa1dbbFiesPCKxlbpk
r3WmB3FO0cU+DuAMDDVtX5bbDmMdeRtEDciIkSjCdLMiBMqjBjcZ6h6QVlOAb1eb
9AUHB9PlAgMBAAECggEADkoDgY/22HA7tyV/ZgbxfppVTlIuRcYMWD/FvoC1RtNd
ObzA/CiL6GnCigiIgHaw0jKtT6dxji5Uh/V2DpnzX4n/+BTqYpZBHCYYRUi2M7NB
N+FWoRDCZU7QCVO+m8dxIiPLUhyAYLAIc0YW8HCTp/pjVZH9GMD6KK4iVoDcj8B2
CHYNSKtBBGbQufD9ZNgnzebrnxKV39H8RL8dqrcjSaFDvx4nBgFY4GKoylgTTdHH
u5nV/9TXScDrj57Q+ISihSbiSP00ZchilgzE4/HU4fWHiGUoGHGoxZep/+yRRn80
igEaGZi2JZ3qnQTZamHbYSPf4xMVqoRc2fDuKpBX0wKBgQDbLMBwmqWp+gr2uoYv
29kDwntFwYnPOuc5OogtYbnFuc9rNU+S1zXFDfJXDDNc6vcX1WK6gSMfLWl2Vv4M
He83uMwwrn1k8EAJk8f9WJVv1pTUYVPXV+q6hxhuQPYFEou9Q1nr+z9wdXJdQ8WN
vnzezS/6C8HFU3Hwtj3th1WtbwKBgQDN2saBeHiUHvmO+fCPUpHSx9Fcnp/KAgmw
nhi9oDRBLETqEy7ycnvSCZz+qmSKz8LGJXNkfcjxXfMNZATJOOD7mZv4AlKVn2D+
uZF/QQ120fOvUW99UQOTEsZGX1Zjb4a4QZ4B23No1mm9rFv62h3eYenpNjffA/bC
cnotAtbR6wKBgQCmuRMmVS1h8Jf4eYjrzQP3DTDyrjejkP4lFXZTdzx2wVKcDfCb
FeSMIoDPYLONohsWYTb6ApPx+nx4DdKw6vB25bdF7OXsK6m631TJTmJWsdeC+wpp
DDK9c1jNPdMnpqTv8tTrYrMuW9kEQzJ7EYUxgspVHi5naYOKBUd0cXdmNwKBgQCa
wMFCS8K59588sQD7feNKRhVKP6V4Q5ftQqzuwSUHabRVFB7S/OXAvKFdgdMb15xh
QX5CKZ2Kdkpl4q8GZtAb1Rq/k19qQ+qzE+YheFIa5TMAtYPO/bxmMFMGTF2xWwI4
OnwCgWt9gNL1WEG9j4Oszob+X1gZO+2huFXIyL2eCQKBgHITOGnSdZmx/kygCl9x
TYFT0JTglz8FAJ3oiZNFwIBIbzWZog/rcKf5vu+M+mEkFpn4LYowBOJigYS2EaTg
708doFdhpX+DuD1nsfw2QIe3Vx1QKfBLJA9Z4XV5qBv1JSabDHvLE0Syg6LMlZbJ
u49zg2q3fCeRoDSjVfUWRC2L
-----END PRIVATE KEY-----
";

enum Key {
    Es256(EcKey),
    Rs256(Box<RsaKey<Sha256>>, Vec<u8>),
}

pub struct Authenticator {
    key: Key,
    pub id: Vec<u8>,
    /// The user handle the credential was made for: the account id's bytes.
    pub user: Vec<u8>,
    /// The origin the client data names.
    pub origin: String,
    /// The RP ID whose hash the authenticator data carries.
    pub rp_id: String,
    pub flags: u8,
    pub counter: u32,
}

impl Authenticator {
    pub fn es256(origin: &str, user: &[u8]) -> Authenticator {
        let key = EcKey::from_slice(&crate::store::random::<32>()).unwrap();
        Authenticator::new(Key::Es256(key), origin, user)
    }

    pub fn rs256(origin: &str, user: &[u8]) -> Authenticator {
        let private = rsa::PrivateKey::from_pkcs8_pem(RS256).unwrap();
        let n = private.n().to_be_bytes().to_vec();
        let n = n[n.len() - 256..].to_vec();
        Authenticator::new(Key::Rs256(Box::new(RsaKey::new(private)), n), origin, user)
    }

    fn new(key: Key, origin: &str, user: &[u8]) -> Authenticator {
        let host = origin
            .split("://")
            .nth(1)
            .unwrap()
            .split(':')
            .next()
            .unwrap();
        Authenticator {
            key,
            id: crate::store::random::<16>().to_vec(),
            user: user.to_vec(),
            origin: origin.to_owned(),
            rp_id: host.to_owned(),
            flags: UP | UV,
            counter: 0,
        }
    }

    fn public_key(&self) -> Vec<u8> {
        let i = |n: i128| Cbor::Integer(n);
        let map: BTreeMap<Cbor, Cbor> = match &self.key {
            Key::Es256(key) => {
                // 0x04 ‖ x ‖ y
                let point = key.verifying_key().to_sec1_bytes();
                BTreeMap::from([
                    (i(1), i(2)),
                    (i(3), i(-7)),
                    (i(-1), i(1)),
                    (i(-2), Cbor::Bytes(point[1..33].to_vec())),
                    (i(-3), Cbor::Bytes(point[33..].to_vec())),
                ])
            }
            Key::Rs256(_, n) => BTreeMap::from([
                (i(1), i(3)),
                (i(3), i(-257)),
                (i(-1), Cbor::Bytes(n.clone())),
                (i(-2), Cbor::Bytes(vec![1, 0, 1])),
            ]),
        };
        serde_cbor_2::to_vec(&Cbor::Map(map)).unwrap()
    }

    fn client_data(&self, kind: &str, challenge: &str) -> Vec<u8> {
        let data = json!({ "type": kind, "challenge": challenge, "origin": self.origin });
        data.to_string().into_bytes()
    }

    fn auth_data(&self, flags: u8) -> Vec<u8> {
        let mut data = Sha256::digest(self.rp_id.as_bytes()).to_vec();
        data.push(flags);
        data.extend(self.counter.to_be_bytes());
        data
    }

    /// The credential `navigator.credentials.create()` gives for `challenge`.
    pub fn create(&self, challenge: &str) -> Value {
        let mut auth_data = self.auth_data(self.flags | AT);
        auth_data.extend([0; 16]);
        auth_data.extend((self.id.len() as u16).to_be_bytes());
        auth_data.extend(&self.id);
        auth_data.extend(self.public_key());
        let text = |s: &str| Cbor::Text(s.into());
        let attestation = Cbor::Map(BTreeMap::from([
            (text("fmt"), text("none")),
            (text("attStmt"), Cbor::Map(BTreeMap::new())),
            (text("authData"), Cbor::Bytes(auth_data)),
        ]));
        json!({
            "id": encode(&self.id),
            "rawId": encode(&self.id),
            "type": "public-key",
            "response": {
                "clientDataJSON": encode(&self.client_data("webauthn.create", challenge)),
                "attestationObject": encode(&serde_cbor_2::to_vec(&attestation).unwrap()),
            },
        })
    }

    /// The credential `navigator.credentials.get()` gives for `challenge`, which moves the sign
    /// count on when it counts.
    pub fn get(&mut self, challenge: &str) -> Value {
        if self.counter > 0 {
            self.counter += 1;
        }
        let auth_data = self.auth_data(self.flags);
        let client_data = self.client_data("webauthn.get", challenge);
        let signed = [&auth_data[..], &Sha256::digest(&client_data)].concat();
        let signature = match &self.key {
            Key::Es256(key) => {
                let signature: EcSignature = key.sign(&signed);
                signature.to_der().as_bytes().to_vec()
            }
            Key::Rs256(key, _) => {
                let signature: rsa::pkcs1v15::Signature = key.sign(&signed);
                signature.to_bytes().to_vec()
            }
        };
        json!({
            "id": encode(&self.id),
            "rawId": encode(&self.id),
            "type": "public-key",
            "response": {
                "clientDataJSON": encode(&client_data),
                "authenticatorData": encode(&auth_data),
                "signature": encode(&signature),
                "userHandle": encode(&self.user),
            },
        })
    }
}
