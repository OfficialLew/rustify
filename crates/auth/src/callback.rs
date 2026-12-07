//! 127.0.0.1 üzerinde tek seferlik yönlendirme dinleyicisi.

use crate::AuthError;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const WAIT: Duration = Duration::from_secs(180);

pub fn bind(port: u16) -> Result<TcpListener, AuthError> {
    let l = TcpListener::bind(("127.0.0.1", port)).map_err(|_| AuthError::PortBusy(port))?;
    l.set_nonblocking(true).map_err(|e| AuthError::Network(e.to_string()))?;
    Ok(l)
}

/// "http://127.0.0.1:8898/login" -> (8898, "/login")
pub fn parse_redirect(uri: &str) -> Option<(u16, String)> {
    let rest = uri.strip_prefix("http://127.0.0.1:")?;
    let (port, route) = rest.split_once('/')?;
    Some((port.parse().ok()?, format!("/{route}")))
}

pub fn wait_for_code(listener: TcpListener, expected_state: &str, route: &str) -> Result<String, AuthError> {
    let start = Instant::now();
    loop {
        if crate::CANCEL.load(Ordering::Relaxed) {
            return Err(AuthError::Cancelled);
        }
        if start.elapsed() > WAIT {
            return Err(AuthError::Timeout);
        }
        match listener.accept() {
            Ok((stream, _)) => match handle(stream, expected_state, route) {
                Some(result) => return result,
                None => continue, // favicon vb. alakasız istek
            },
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(AuthError::Network(e.to_string())),
        }
    }
}

fn handle(mut stream: TcpStream, expected_state: &str, expected_route: &str) -> Option<Result<String, AuthError>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).ok()?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let line = req.lines().next()?;
    let path = line.strip_prefix("GET ")?.split(' ').next()?;
    let (route, query) = path.split_once('?').unwrap_or((path, ""));
    if route != expected_route {
        respond(&mut stream, "404 Not Found", "");
        return None;
    }

    let mut code = None;
    let mut state = None;
    let mut error = None;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        match k {
            "code" => code = Some(decode(v)),
            "state" => state = Some(decode(v)),
            "error" => error = Some(decode(v)),
            _ => {}
        }
    }

    let result = if error.is_some() {
        Err(AuthError::Denied)
    } else if state.as_deref() != Some(expected_state) {
        Err(AuthError::BadCallback)
    } else {
        code.ok_or(AuthError::BadCallback)
    };
    let msg = if result.is_ok() {
        "Giriş tamamlandı. Bu sekmeyi kapatıp Rustify'a dönebilirsin."
    } else {
        "Giriş tamamlanamadı. Rustify'a dönüp tekrar dene."
    };
    respond(&mut stream, "200 OK", msg);
    Some(result)
}

fn respond(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!doctype html><meta charset=utf-8><title>Rustify</title><body style=\"font:16px system-ui;background:#16161c;color:#eee;display:grid;place-items:center;height:100vh;margin:0\"><p>{message}</p>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{body}",
        body.len()
    );
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                let h = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|x| u8::from_str_radix(x, 16).ok());
                match h {
                    Some(v) => {
                        out.push(v);
                        i += 3;
                    }
                    None => {
                        out.push(b'%');
                        i += 1;
                    }
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::{decode, parse_redirect};

    #[test]
    fn parses_redirect_uri() {
        assert_eq!(parse_redirect("http://127.0.0.1:8898/login"), Some((8898, "/login".to_string())));
        assert_eq!(parse_redirect("http://localhost:8898/login"), None);
    }

    #[test]
    fn decodes_percent_and_plus() {
        assert_eq!(decode("a%20b+c%2Fd"), "a b c/d");
        assert_eq!(decode("100%"), "100%");
        assert_eq!(decode("%zz"), "%zz");
    }
}
