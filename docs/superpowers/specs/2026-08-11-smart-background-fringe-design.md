# Smart transparent-background fringe removal

## Problem

GM Gallery 0.4.0 removes only near-white pixels connected to an image edge. Raster artwork extracted from PDFs is commonly anti-aliased against white: pixels along the subject silhouette contain a mixture of foreground colour and white and therefore fall below the conservative white threshold. Those pixels remain visible as white or gray specks when the image is presented on black.

The real managed Peryton demonstrates the failure. After the current transform, 24,504 opaque pixels touch transparent background. Of those, 12,605 have a minimum RGB channel of at least 180, but only 35 still meet the existing minimum-channel threshold of 235.

## Chosen design

Keep the existing non-destructive **Transparent (remove white)** mode and improve its transform in two stages:

1. Find confident white background connected to the outer image edge. Use eight-direction connectivity so diagonal white background is not stranded.
2. Starting from that confirmed transparent background, inspect only the first three pixels of the remaining silhouette. Remove the contribution of a white matte using colour-to-alpha conversion. Pixels with less than 25% white contribution remain unchanged and stop further propagation, so the pass cannot cross a dark outline to reach enclosed pale details. White-blended edge pixels become partially or fully transparent and have their RGB colour decontaminated so they do not glow on black.

The fringe pass is spatially bounded rather than driven by a broadly lowered white threshold. Enclosed white details more than three pixels from the confirmed background remain opaque. The managed original and source PDF or image remain unchanged.

## Data flow

`removeEdgeConnectedWhite` continues to receive a managed PNG and return a virtual transformed PNG. It will:

- decode to RGBA;
- flood-fill confident background into a mask;
- compute a maximum three-pixel distance from that mask;
- apply white-matte colour-to-alpha conversion only inside that fringe;
- encode the transformed RGBA pixels as PNG.

The same transform remains shared by controller thumbnails, the inspector preview, audience presentation, and image combination. No catalog migration or UI change is required.

## Safety and fallback

- **Original** continues to bypass all processing.
- Invalid or unreadable assets continue through the existing asset error handling.
- Background transformation remains local and deterministic.
- The fringe width is intentionally fixed and narrow; the fix does not add user-facing sensitivity controls.

## Testing and acceptance

Automated coverage will prove that:

- diagonal near-white background is removed;
- a gray anti-aliased fringe beside confirmed white background becomes decontaminated partial transparency rather than opaque gray;
- a dark subject pixel remains effectively opaque;
- enclosed white detail outside the three-pixel fringe remains opaque;
- existing transparent pixels and managed-asset delivery continue to work.

Manual acceptance will use the real managed Peryton in an isolated copy of the app library. The silhouette should no longer show a white halo on black, while fine dark feather and antler edges remain present. The original mode must still show the unchanged source image.

This backwards-compatible correction releases as GM Gallery 0.4.1 with a fresh unsigned Apple Silicon DMG.
