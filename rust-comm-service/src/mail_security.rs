//! Outgoing-mail safety: plain-language failure messages and encryption of stored mailbox passwords.

use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::{engine::general_purpose::STANDARD, Engine};

const PREFIX: &str = "enc:v1:";
const NONCE_LEN: usize = 12;

/// Safe-to-show explanation of an SMTP failure. The raw server text belongs in the log only.
pub fn friendly_mail_error(raw: &str) -> &'static str {
    let t = raw.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| t.contains(w));
    if has(&["certificate", "tls", "ssl", "handshake"]) {
        "The system is working, but a secure connection to the email service could not be set up, so the email was not sent. Please try again in a few minutes; if it keeps happening, contact the system administrator."
    } else if has(&["454", "421", "450", "451", "452", "too many", "rate limit", "quota"]) {
        "The system is working, but the email service is busy right now, so the email was not sent. Please wait a few minutes and try again."
    } else if has(&["535", "534", "authentication", "username and password", "credentials"]) {
        "The system is working, but the email service refused the sending account. Please check the email address and app password in the sender settings."
    } else if has(&["550", "551", "553", "501", "recipient", "mailbox"]) {
        "The system is working, but the email service rejected the recipient's email address. Please check the address."
    } else if has(&["timed out", "timeout", "connection", "dns", "network", "resolve"]) {
        "The system is working, but the email service could not be reached, so the email was not sent. Please try again in a few minutes."
    } else {
        "The system is working, but the email could not be sent. Please try again in a few minutes; if it keeps happening, contact the system administrator."
    }
}

/// 64 hex characters -> 32-byte key. Anything else means "no key".
pub fn parse_key(hex: &str) -> Option<[u8; 32]> {
    let hex = hex.trim();
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut key = [0u8; 32];
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(key)
}

/// Key from MAIL_CRED_KEY, if configured.
pub fn key_from_env() -> Option<[u8; 32]> {
    std::env::var("MAIL_CRED_KEY").ok().and_then(|v| parse_key(&v))
}

/// Value to store. Without a key the password is stored as before, so a missing setting never breaks saving.
pub fn protect(plain: &str, key: Option<[u8; 32]>) -> anyhow::Result<String> {
    let Some(key) = key else {
        return Ok(plain.to_string());
    };
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let sealed = cipher
        .encrypt(&nonce, plain.as_bytes())
        .map_err(|_| anyhow::anyhow!("could not encrypt the mail password"))?;
    let mut blob = nonce.to_vec();
    blob.extend_from_slice(&sealed);
    Ok(format!("{PREFIX}{}", STANDARD.encode(blob)))
}

/// Password to use. Rows saved before encryption (no prefix) are returned unchanged.
pub fn reveal(stored: &str, key: Option<[u8; 32]>) -> anyhow::Result<String> {
    let Some(encoded) = stored.strip_prefix(PREFIX) else {
        return Ok(stored.to_string());
    };
    let key = key.ok_or_else(|| anyhow::anyhow!("MAIL_CRED_KEY is not set, so the stored mail password cannot be read"))?;
    let blob = STANDARD.decode(encoded)?;
    if blob.len() <= NONCE_LEN {
        anyhow::bail!("stored mail password is damaged");
    }
    let (nonce, sealed) = blob.split_at(NONCE_LEN);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key));
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce), sealed)
        .map_err(|_| anyhow::anyhow!("stored mail password could not be decrypted (wrong MAIL_CRED_KEY?)"))?;
    Ok(String::from_utf8(plain)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [7u8; 32];

    #[test]
    fn rejected_login_is_explained_without_server_text() {
        let m = friendly_mail_error("permanent error (535): 5.7.8 Username and Password not accepted");
        assert!(m.contains("refused the sending account"));
        assert!(m.starts_with("The system is working"));
        assert!(!m.contains("5.7.8"));
    }

    #[test]
    fn tls_recipient_busy_and_network_failures_each_get_their_own_message() {
        assert!(friendly_mail_error("TLS handshake failed: certificate verify failed").contains("secure connection"));
        assert!(friendly_mail_error("permanent error (550): 5.1.1 no such user").contains("recipient"));
        assert!(friendly_mail_error("transient error (454): too many login attempts").contains("busy"));
        assert!(friendly_mail_error("Connection error: timed out").contains("could not be reached"));
        assert!(friendly_mail_error("boom").contains("could not be sent"));
    }

    #[test]
    fn protect_then_reveal_returns_the_password_and_hides_it_at_rest() {
        let stored = protect("abcd efgh ijkl mnop", Some(KEY)).unwrap();
        assert!(stored.starts_with("enc:v1:"));
        assert!(!stored.contains("abcd"));
        assert_eq!(reveal(&stored, Some(KEY)).unwrap(), "abcd efgh ijkl mnop");
    }

    #[test]
    fn old_plain_rows_still_work_and_no_key_keeps_old_behaviour() {
        assert_eq!(reveal("legacy-pass", Some(KEY)).unwrap(), "legacy-pass");
        assert_eq!(reveal("legacy-pass", None).unwrap(), "legacy-pass");
        assert_eq!(protect("legacy-pass", None).unwrap(), "legacy-pass");
    }

    #[test]
    fn encrypted_rows_fail_loudly_without_the_right_key() {
        let stored = protect("secret", Some(KEY)).unwrap();
        assert!(reveal(&stored, None).is_err());
        assert!(reveal(&stored, Some([8u8; 32])).is_err());
    }

    #[test]
    fn key_must_be_64_hex_characters() {
        assert!(parse_key(&"ab".repeat(32)).is_some());
        assert!(parse_key("short").is_none());
        assert!(parse_key(&"zz".repeat(32)).is_none());
    }
}
