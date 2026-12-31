# Ctrlword offline OCR worker

This is an internal bundled worker communicating through private stdin/stdout JSON pipes, not an HTTP OCR service. The application remains Tauri 1 + Rust + React. Users do not install Python. Models and code are loaded from the installation directory and never downloaded at runtime.

Engine: RapidOCR 3.10.0 + ONNX Runtime CPU 1.32.0, PP-OCRv6 tiny detector/recognizer. Startup performs a warm-up pass; while it warms, Rust uses the existing Windows OCR fallback. Each job has a deadline; a timed-out worker is terminated before it can answer a later request. The captured frame stays local. Text goes only to the user's configured translation provider.

Build on Windows x64 with Python 3.13:

```
python -m venv ocr/.venv
ocr/.venv/Scripts/python -m pip install -r ocr/requirements.lock
ocr/.venv/Scripts/python ocr/build.py
pnpm tauri build
```

Build-time model downloads use RapidOCR's official model registry, with its built-in SHA256 verification. Output: `src-tauri/ocr/ctrlword-ocr/`. The build records model hashes and copies dependency license files. Keep this directory in the installer resources; do not commit executable build output.

Sources: https://github.com/RapidAI/RapidOCR (Apache-2.0), https://github.com/PaddlePaddle/PaddleOCR (models), https://github.com/microsoft/onnxruntime (MIT). Model language coverage is not a promise of equal accuracy in every language. Russian/Korean currently use Windows language packs when explicitly selected. Full formula recognition is not provided; the UI retains the original visible crop for comparison.
