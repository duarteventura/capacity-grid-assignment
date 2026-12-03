# Browser end-to-end check

Drives the running grid in headless Chromium: the planted seed cases, week
navigation, a save, a failed save and validation. Needs `make up` running; it
joins the Compose network, so nothing in the run environment changes.

```bash
docker run --rm --network capacity-grid-assignment_default -v "$PWD/e2e:/e2e" \
  mcr.microsoft.com/playwright/python:v1.49.0-noble \
  sh -c "pip install -q playwright==1.49.0 && python /e2e/grid_flow.py http://web:3000"
```

The image is large (~1.5 GB) on first pull. The check edits Dee Okafor's weekly
hours and restores the seeded 40h when it finishes.
