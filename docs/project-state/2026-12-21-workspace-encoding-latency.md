# Workspace save latency · 21 December 2026

## Error and decision

In the authenticated local changed-parts test, editing one of 600 companies sends 362 bytes. The browser still prepares the full fallback and its recovery copy. The server shares the same encoder. Each LZW lookup built a variable-length string for the prefix and next byte, even when the dictionary was full. This is a reproduced CPU cost. No trace from the reported production session was available.

Represent each lookup by the 16-bit code of the prefix followed by an 8-bit byte. Emit the same big-endian codes into 8 KiB chunks. The dictionary still freezes at 65,536 entries. No migration, change to retry policy, ownership, archive durability or server acknowledgement. Revert the encoder change to roll back. Both versions read the same bytes.

## Regression checks

Run the customer workspace tests, including workspace-encoding-latency.test.js for an exact pre-change vector, then run the backend changed-parts-save-budget and workspace-save-journey tests serially with LEADINTEL_REQUIRE_BROWSER=true and LEADINTEL_CHROMIUM_PATH set to Chromium. For timing, bracket the awaited saveWorkspace() inside the budget test with performance.now() and inspect LeadIntelWorkspacePatchState.last immediately afterwards. Compare the patched edit separately from the initial full upload. Keep timings diagnostic because runner load varies.

Six synthetic preparations and recovery snapshots (three each at 2.46 and 6.84 MB) matched the old output by digest prefix. Median combined preparation and snapshot time for 600 companies fell from 2,515 to 765 ms. For 1,600 companies it fell from 2,996 to 1,090 ms. These are local CPU-path wall times, excluding transport and database work.
