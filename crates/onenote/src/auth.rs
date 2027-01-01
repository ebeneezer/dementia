//! Public desktop client. Keep the verifier on the native side, never request
//! refresh tokens and accept only the callback for this particular attempt.
use crate::Result;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{redirect, Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{sync::Mutex, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    sync::oneshot,
    time::timeout,
};
use zeroize::Zeroizing;

const AUTHORITY: &str = "https://login.microsoftonline.com/common/oauth2/v2.0";
const SCOPE: &str = "https://graph.microsoft.com/Notes.Read";

#[derive(Default)]
pub struct Login(Mutex<Option<oneshot::Sender<()>>>);

impl Login {
    pub fn cancel(&self) {
        if let Ok(mut slot) = self.0.lock() {
            slot.take();
        }
    }
    pub async fn start(&self, client_id: &str, german: bool) -> Result<String> {
        let id = uuid::Uuid::parse_str(client_id).map_err(|_| "client-id")?;
        if id.is_nil() {
            return Err("client-id");
        }
        let id = id.to_string();
        let (send, cancel) = oneshot::channel();
        *self.0.lock().map_err(|_| "login")? = Some(send);
        tokio::select! {
            _=cancel=>Err("cancelled"),
            result=timeout(Duration::from_secs(300),authorize(&id,german))=>result.map_err(|_|"timeout")?,
        }
    }
}

fn nonce() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|_| "random")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn callback(line: &str, state: &str) -> Option<Result<String>> {
    let query = line.strip_prefix("GET /?")?.split_once(" HTTP/")?.0;
    let url = Url::parse(&format!("http://localhost/?{query}")).ok()?;
    let mut states = url.query_pairs().filter(|(k, _)| k == "state");
    if states.next()?.1 != state || states.next().is_some() {
        return None;
    }
    let code = url
        .query_pairs()
        .find(|(k, v)| k == "code" && !v.is_empty())
        .map(|(_, v)| v.into_owned());
    Some(code.ok_or("denied"))
}

async fn authorize(id: &str, german: bool) -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|_| "loopback")?;
    let redirect = format!(
        "http://localhost:{}",
        listener.local_addr().map_err(|_| "loopback")?.port()
    );
    let verifier = Zeroizing::new(nonce()?);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = nonce()?;
    let url = Url::parse_with_params(
        &format!("{AUTHORITY}/authorize"),
        &[
            ("client_id", id),
            ("response_type", "code"),
            ("response_mode", "query"),
            ("redirect_uri", &redirect),
            ("scope", SCOPE),
            ("prompt", "select_account"),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
        ],
    )
    .map_err(|_| "login")?;
    open::that_detached(url.as_str()).map_err(|_| "browser")?;
    let code = loop {
        let (mut stream, _) = listener.accept().await.map_err(|_| "loopback")?;
        let mut line = String::new();
        let mut reader = BufReader::new((&mut stream).take(16_384));
        if !matches!(
            timeout(Duration::from_secs(2), reader.read_line(&mut line)).await,
            Ok(Ok(_))
        ) {
            continue;
        }
        let Some(result) = callback(&line, &state) else {
            continue;
        };
        let message = if german {
            "Zurück zu Dementia."
        } else {
            "Return to Dementia."
        };
        let reply=format!("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{message}");
        let _ = stream.write_all(reply.as_bytes()).await;
        break Zeroizing::new(result?);
    };
    drop(listener);
    #[derive(Deserialize)]
    struct Token {
        access_token: String,
    }
    let token = Client::builder()
        .redirect(redirect::Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| "login")?
        .post(format!("{AUTHORITY}/token"))
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", id),
            ("code", code.as_str()),
            ("redirect_uri", &redirect),
            ("code_verifier", verifier.as_str()),
            ("scope", SCOPE),
        ])
        .send()
        .await
        .map_err(|_| "login")?
        .error_for_status()
        .map_err(|_| "denied")?
        .json::<Token>()
        .await
        .map_err(|_| "login")?;
    Ok(token.access_token)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_own_callback() {
        assert_eq!(
            callback("GET /?state=s&code=ok%2B1 HTTP/1.1", "s"),
            Some(Ok("ok+1".into()))
        );
        assert_eq!(
            callback("GET /?state=s&error=access_denied HTTP/1.1", "s"),
            Some(Err("denied"))
        );
        for line in [
            "GET /?state=q&code=x HTTP/1.1",
            "GET /?code=x HTTP/1.1",
            "GET /?state=s&state=q&code=x HTTP/1.1",
            "GET /favicon.ico HTTP/1.1",
        ] {
            assert!(callback(line, "s").is_none());
        }
    }
}
