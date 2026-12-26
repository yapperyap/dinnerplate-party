# Professional editor upgrade

This revision builds on the existing local-first Dinnerplate editors, including their project storage, workspace recovery, captioning, automation and offline distribution. It does not change the site's server/data model or require a new account.

## Video Editor

- Edit, Color and Audio are focused arrangements of the same editor; use Export from the workspace selector or the original Export button. New timelines have more visible track area and compact desktop controls.
- Set the sequence FPS and use the frame timecode, frame step controls, timeline snapping or Precision edit for signed frame changes. Ripple trim, roll, slip and slide respect lane bounds and locked clips. Complex transition-linked edits continue to use the existing transition controls.
- Actual source filmstrips are sampled on demand, using one bounded decoder and a cache. The inspector has RGB lift/gamma/gain and temperature, local 3D .cube LUT import, an interpolation graph for keyframes, and preview histogram, luma waveform and approximate vectorscope.
- Audio clips and lanes use dB gain controls, solo, clipping indications and live peak meters. Keep audio pitch during speed changes uses browser pitch preservation (Auto/Compatibility render path).
- Delivery includes selected ranges, video/audio bitrate targets, MP4/MKV and transparent PNG-sequence ZIP with frame metadata. Compatibility rendering now treats expected browser play/pause interruptions as normal instead of aborting the job; genuine unsupported media errors still stop the export. Bitrates are targets, not exact file averages.
- Missing media can be explicitly relinked to a compatible file without moving edited clips. Replacement media uses a new identifier so other projects and undo history remain unchanged.

## Music Editor

- Arrange, Compose and Mix focus the workflow. New pitched tracks use Piano Roll and drum tracks use Beat Maker, while both views still edit the same notes.
- The mixer has channel strips, dB faders, stereo meters, buses, sends, pan, automation, master controls and non-destructive track bounce. The piano roll includes velocity editing, scale and ghost-note aids, chord entry, triplet snapping and quantize strength.
- Sound design includes optional ADSR, visual adjustable EQ and compressor settings. Automation supports more parameters. Track arming, input metering, punch recording and separate takes supplement the existing recording offset and count-in.
- Export aligned wet or dry track stems in one ZIP, or retain existing single WAV/MP3/MIDI workflows. Offline plugin export compatibility is checked before rendering.
- Mastering analysis measures gated K-weighted loudness, sample peak/RMS and an estimated oversampled true peak; optional export normalization respects a peak ceiling. Live spectrum/peak hold aid mixing. A local AudioWorklet sidechain compressor uses a selectable detector track, with detector isolation for wet stems, bounces and track snapshots. Browsers unable to initialize AudioWorklet provide an error rather than silently skipping the effect.

## Shared workflow

Saved music snapshots in the Video Editor have Open source song and Refresh music snapshot media actions. Refresh creates a new locally rendered source, retains clip timing and edits and is undoable. Shorter replacement sources and locked lanes fail safely rather than changing the timeline. Imported project files without a saved local source remain independent.

Version History links expose the existing local recovery checkpoints. Settings shows origin storage usage, remaining estimated space, and whether durable storage is granted. A user may request durability where supported; local backups remain essential.

## Limits and validation

- No remote processing or upload service is added. Native desktop plug-ins (VST/AU/CLAP) are not browser-executable. Device codec support and project size still determine which exports run and whether real-time rendering can keep up. PNG sequence is bounded to protect memory.
- These are incremental professional features, not a full desktop NLE or DAW replacement. Advanced nested sequences, motion tracking, freeform masks, custom Bézier handles and complete multitrack vocal comping remain separate future work.
- For local QA download and verify the named v154 source archive, overlay the repository's site-overlay, serve that complete dist with clean URL routing, and use the Node tests in tests/ and source archive. Browser tests accept a localhost address and an optional Chromium executable. The build-local-version.py script is used by Pages to create the portable ZIP.
