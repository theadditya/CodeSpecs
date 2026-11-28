# CodeSpecs

Lightweight desktop app for tracing **C, C++, and Python** programs step by step.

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

## Running programs

- **Python:** Release builds include a Python 3 runtime for Windows, Linux, Intel macOS, and Apple silicon macOS.
- **Windows C/C++:** The release build includes the MinGW-w64 compiler and GDB. Users do not need to install those tools separately.
- **Linux C/C++:** Requires GCC/G++ with GDB Python scripting support, or Clang/LLDB with Python scripting support.
- **macOS C/C++:** Requires Xcode Command Line Tools (Clang and LLDB with Python scripting support). Apple’s compiler uses the local SDK supplied with those tools.

CodeSpecs checks that the debugger can actually run its Python tracing script. If a required tool is missing, the status beside the app name shows **Needs setup**, and the Trace action displays the missing-tool error in the Console / I/O panel.

The current release workflow bundles Python on all three operating systems and the C/C++ toolchain on Windows. Linux and macOS use their system C/C++ development tools; Apple’s SDK is provided with Xcode Command Line Tools and is not included in the app.
