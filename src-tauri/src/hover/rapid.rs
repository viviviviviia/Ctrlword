//! Persistent bundled worker. Only local pipes; no HTTP service or Python install required.
use super::*;
use once_cell::sync::Lazy;
use std::os::windows::process::CommandExt;
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        mpsc::{self, Receiver},
        Mutex,
    },
    time::{Duration, Instant},
};

struct Worker {
    child: Child,
    input: ChildStdin,
    output: Receiver<Result<Vec<OcrWord>, String>>,
}
impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
static MEMO: Lazy<Mutex<super::memo::OcrMemo>> = Lazy::new(|| Mutex::new(Default::default()));
static WORKER: Lazy<Mutex<Option<Worker>>> = Lazy::new(|| Mutex::new(None));

fn start(app: &tauri::AppHandle) -> Result<Worker, String> {
    let path = app
        .path_resolver()
        .resolve_resource("ocr/ctrlword-ocr/ctrlword-ocr.exe")
        .ok_or("OCR resource unavailable")?;
    let mut child = Command::new(path)
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "OCR worker unavailable")?;
    let input = child.stdin.take().ok_or("OCR input unavailable")?;
    let stdout = child.stdout.take().ok_or("OCR output unavailable")?;
    let (sender, output) = mpsc::channel();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let parsed = line
                .map_err(|_| "OCR pipe failed".to_string())
                .and_then(|line| {
                    if line.len() > 4_000_000 {
                        return Err("OCR response too large".into());
                    }
                    let data: Value =
                        serde_json::from_str(&line).map_err(|_| "OCR response invalid")?;
                    serde_json::from_value(data["words"].clone())
                        .map_err(|_| "OCR recognition failed".into())
                });
            if sender.send(parsed).is_err() {
                break;
            }
        }
    });
    Ok(Worker {
        child,
        input,
        output,
    })
}

fn run(
    app: &tauri::AppHandle,
    request: Value,
    timeout: Duration,
    nonblocking: bool,
) -> Result<Vec<OcrWord>, String> {
    let mut slot = if nonblocking {
        WORKER.try_lock().map_err(|_| "OCR warming up")?
    } else {
        WORKER.lock().map_err(|_| "OCR busy")?
    };
    if slot.is_none() {
        *slot = Some(start(app)?);
    }
    let worker = slot.as_mut().unwrap();
    let sent = writeln!(worker.input, "{}", request).and_then(|_| worker.input.flush());
    let response = if sent.is_ok() {
        worker
            .output
            .recv_timeout(timeout)
            .map_err(|_| "OCR timed out".to_string())
            .and_then(|v| v)
    } else {
        Err("OCR pipe failed".into())
    };
    if response.is_err() {
        *slot = None;
    } // kill timed-out work; stale replies cannot reach the next request.
    response
}
pub fn recognize(app: &tauri::AppHandle, png: &[u8]) -> Result<Vec<OcrWord>, String> {
    use base64::Engine;
    if let Some(words) = MEMO
        .lock()
        .map_err(|_| "OCR memo unavailable")?
        .get(png, Instant::now())
    {
        log::debug!("Ctrlword OCR memo hit");
        return Ok(words);
    }
    let words = run(
        app,
        json!({"image":base64::engine::general_purpose::STANDARD.encode(png)}),
        Duration::from_secs(4),
        true,
    )?;
    MEMO.lock()
        .map_err(|_| "OCR memo unavailable")?
        .remember(png, &words, Instant::now());
    Ok(words)
}
pub fn warmup(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let _ = run(&app, json!({"warmup":true}), Duration::from_secs(15), false);
    });
}
