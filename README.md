# Dinnerplate

Dinnerplate is a local-first browser workspace for editing media and PDFs, making music, taking notes, and using other tools. The live site is [dinnerplate.party](https://dinnerplate.party).

## Download version 149

Open [release v149](https://github.com/yapperyap/dinnerplate-party/releases/tag/v149) and expand **Assets**.

| File | Use it to |
| --- | --- |
| `dinnerplate-local-html.zip` | Run Dinnerplate locally, including offline. |
| `dinnerplate-source-v149.tar.gz` | Edit or host the website. This archive contains the editable HTML, CSS, JavaScript, bundled assets, build scripts, and tests. |
| `SHA256SUMS.txt` | Verify both downloads. |

Use the named source archive for the website. GitHub’s automatically generated source downloads contain the repository files at the release tag.

## Run the offline version

1. Extract the entire `dinnerplate-local-html.zip` file to its own folder.
2. Open the extracted `dinnerplate` folder. On Windows, double-click `start-local.bat`. On macOS or Linux, open a terminal in that folder and run `python3 start-local.py`. The launcher uses Python 3 and serves Dinnerplate on your computer.
3. Open the local address shown by the launcher if it does not open automatically. Keep the terminal open while you use Dinnerplate.

Some apps need the launcher to load their modules. Optional AI models, Wikipedia archives, and emulator images are separate downloads. Export your projects from the live site and import them into your local copy to bring your work with you.

## Host your own copy

1. Extract `dinnerplate-source-v149.tar.gz`. If your extractor leaves a `.tar` file, extract that file too.
2. Open the extracted `dinnerplate-source-v149` folder. The `dist` folder contains the ready-to-host site. You can edit its HTML, CSS, and JavaScript without a build step.
3. To preview locally, open a terminal in `dinnerplate-source-v149` and run `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist`. On Windows, use `py -3` in place of `python3` if needed. Open `http://127.0.0.1:8000/` in your browser. Press Ctrl+C in the terminal to stop the server.
4. To put your copy online, upload the entire `dist` folder to a static host as the site root. The host should serve `dist/index.html` at `/`. Enable HTTPS and set the host to resolve clean URLs to the corresponding HTML files. Check the home page and open an editor from it before sharing the address.

The [beginner hosting guide](docs/HOSTING.md) has step-by-step instructions for Netlify Drop and Caddy, plus troubleshooting.

Earlier builds are listed in this repository’s [releases](https://github.com/yapperyap/dinnerplate-party/releases). The [original v106 download](https://github.com/yapperyap/dinnerplate-party-legacy/releases/tag/v106) is in the private legacy repository.
