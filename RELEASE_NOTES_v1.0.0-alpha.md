# CodeSpecs v1.0.0-alpha

The first alpha release of CodeSpecs is here: a desktop app for running code and exploring how it executes, step by step.

## What’s included

- Run and trace **C, C++, and Python** code.
- Step forward and backward through an execution trace.
- Inspect variables and memory changes as the program runs.
- Set breakpoints to jump to specific lines.
- View execution errors in the trace.

## Getting started

Download and launch the build for your operating system. Windows builds include a portable `.exe` and an installer `.exe`; find them in the `codespecs-win` artifact for the **Build Cross-Platform Installers** workflow. The app bundles Python on Windows, Linux, and macOS. The Windows build also bundles MinGW-w64 for C and C++.

Linux C/C++ tracing needs GCC/G++ and GDB with Python support, or Clang/LLDB with Python support. macOS C/C++ tracing needs Xcode Command Line Tools. The C/C++ compiler and debugger are not bundled on Linux or macOS in this alpha release.

## Alpha release

This is an early release. Features and behavior may change as CodeSpecs develops. Please report issues you encounter so they can be addressed in future releases.
