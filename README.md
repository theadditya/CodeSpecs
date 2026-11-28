# CodeSpecs

Lightweight Desktop Execution & Memory Structure Visualizer for **C, C++, Python, and JavaScript**.

## Run & Test Locally

```bash
npm install
npm run dev         # Launch in development mode
npm run typecheck   # TypeScript checks (main + renderer)
npm run test        # Run Vitest unit & runner tests
npm run build       # Compile production bundle to out/
npm run preview     # Preview built Electron app
```

## Build Installers

```bash
npm run build:linux  # Outputs .AppImage and .deb in dist/
npm run build:win    # Outputs Windows .exe (NSIS + portable) in dist/ (run on Windows)
npm run build:mac    # Outputs macOS .dmg and .zip (x64 + arm64) in dist/ (run on macOS)
```

Push a `v*` tag (or trigger **Build Cross-Platform Installers** manually) to build Linux, Windows, and macOS installers automatically via `.github/workflows/release.yml`.

## Host Toolchains

- **JavaScript:** Built-in (uses Electron's Node `worker_threads`).
- **Python:** Requires Python 3 on `PATH` (`python3`, `python`, or `py -3` on Windows).
- **C / C++:**
  - **Linux:** `gcc` / `g++` and `gdb`
  - **Windows:** MinGW-w64 (`gcc` / `g++` and `gdb` with Python support) on `PATH`
  - **macOS:** Xcode Command Line Tools (`clang` / `clang++` and `lldb`) or `gcc`/`g++` + `gdb`
