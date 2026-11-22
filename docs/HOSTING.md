# Hosting Dinnerplate for beginners

## Run it on your computer

1. Open **Releases** in this repository and download `dinnerplate-local-html.zip` from the release assets.
2. Extract the entire ZIP. On Windows, double-click `start-local.bat`. On macOS or Linux, open a terminal in the extracted `dinnerplate` folder and run `python3 start-local.py`. Install Python 3 first if the command is unavailable.
3. Open [http://127.0.0.1:8766/index.html](http://127.0.0.1:8766/index.html) if a browser tab does not open. Leave the terminal open while using Dinnerplate. Press **Ctrl+C** to stop it.

The ZIP contains the app. Export your projects from the original site and import the backups in the new copy if you want to move your work. Optional AI models, Wikipedia archives, and operating-system images are separate downloads.

## Prepare the files for web hosting

1. Open **Releases** and download the asset named `dinnerplate-source-v136.tar.gz`. The release’s auto-generated **Source code** links archive the GitHub commit. Use the named source asset for the complete site snapshot.
2. Extract the archive. On Windows, use a tool that supports `.tar.gz`, or open PowerShell in your download folder and run:

~~~powershell
mkdir dinnerplate-source
tar -xzf dinnerplate-source-v136.tar.gz -C dinnerplate-source
~~~

3. In the extracted files, find `dist/index.html`. The `dist/` folder is the web root. Keep its subfolders, including `vendor/` and `offline/`. Dinnerplate uses plain HTML, CSS, and JavaScript and can be served directly without a build command, database, or application server.

## Deploy with Netlify Drop

1. Sign in at [Netlify Drop](https://app.netlify.com/drop) and select the team where you want your copy.
2. Drag the extracted **dist** folder into the upload area. Use the deployment’s HTTPS URL to open the site.
3. Open the Photo Editor and refresh it. The supplied `dist/_redirects` file maps clean editor URLs to their HTML files.
4. To update the same site later, modify `dist/` and use the upload area on that site’s **Deploys** page.

A private repository and a private website are separate. Check your host’s access settings if the deployed copy should be private. [Netlify deployment docs](https://docs.netlify.com/deploy/create-deploys/)

## Self-host with Caddy

1. Install [Caddy](https://caddyserver.com/docs/install) on your server. Copy the contents of `dist/` to `/srv/dinnerplate` or another directory the Caddy service can read.
2. Point a new hostname at the server and allow inbound ports 80 and 443. Add this block to your Caddyfile, replacing the example hostname and path.

~~~caddyfile
dinnerplate.example.com {
    root * /srv/dinnerplate
    encode zstd gzip
    try_files {path} {path}.html =404
    file_server
}
~~~

3. On a typical Linux installation with systemd, check the configuration and reload:

~~~sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
~~~

## Check the hosted copy

- Load the homepage, then reload `/photo-editor` and `/PDF-editor` directly. Match uppercase and lowercase letters. If the homepage opens but editors return 404, check the clean URL routing.
- Open a local image or PDF in an editor. If assets fail to load, check that the full `dist/` tree was kept together.
- Try the site’s offline download. The host must serve the original `offline/` manifest and parts.
- Use HTTPS or loopback localhost for features that use service workers or device permissions. You may need to allow the camera or microphone in the browser.
- When moving an existing public site to a new primary domain, update the canonical tags, sitemap, and robots file before indexing the new copy.
