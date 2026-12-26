# Dinnerplate

Dinnerplate is a free, local-first browser workspace for creative work, productivity, and everyday utilities. Open it in your browser and start working without installing a desktop application or creating an account.

**[Visit dinnerplate.party](https://dinnerplate.party)** · **[Download the offline release](https://github.com/yapperyap/dinnerplate-party/releases)**

## What's inside

- **Video editing** — multitrack timelines, precision trimming, transitions, titles, keyframes, audio mixing, color grading, scopes, and local video export.
- **Music and audio** — piano roll, beat maker, instruments, channel-strip mixer, audio recording, effects, stem export, and mastering tools.
- **Photo editing and 3D design** — image adjustments, compositing, drawing, and browser-based 3D modeling.
- **Productivity** — PDF editing, document scanning, notes, office tools, ebook reader, file organization, and metadata cleaning.
- **Utilities and experiments** — local AI, offline Wikipedia, QR code generation, NFC tools on supported devices, device tests, chess, soundboard, and more.

Dinnerplate is designed to keep your projects and imported files in your browser's local storage. Some optional tools need additional downloads or compatible hardware. Export important projects and keep your own backups.

## Use Dinnerplate offline

Open the [Releases page](https://github.com/yapperyap/dinnerplate-party/releases), select the latest release, and download `dinnerplate-local-html.zip` from **Assets**. The included `SHA256SUMS.txt` lets you verify the download.

1. Extract the entire ZIP into a folder.
2. In the extracted `dinnerplate` folder, double-click `start-local.bat` on Windows, or run `python3 start-local.py` on macOS or Linux.
3. Open the local address shown by the launcher. Keep its terminal open while you work.

The launcher uses Python 3 and serves the files only on your computer. Some tools require the launcher rather than opening the HTML files directly; optional AI models, encyclopedia archives, and emulator images are separate downloads. Import an exported project to move it between the live and offline versions.

## Source and self-hosting

This repository contains the tracked site updates, deployment workflow, tests, and documentation. The workflow verifies the base source archive, applies the tracked overlay, and builds the same offline ZIP that is distributed on the live site and GitHub Releases.

For the full source and instructions, read the [self-hosting guide](docs/HOSTING.md). The original Dinnerplate code is licensed under the [MIT License](LICENSE); bundled third-party assets retain their own licenses.

Made by [yapperyap](https://github.com/yapperyap).
