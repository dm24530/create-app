# Video Fission Full Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the Video Fission workbench from a working MVP into a production-capable flow covering versioning, recovery, keyframes, voice/subtitles/BGM, deterministic rendering, QC, compliance, cost controls, A/B batches, materials, and templates.

**Architecture:** Keep `/video-fission` as an independent workbench. Reuse existing text, image, video, and audio APIs. Persist all project/version/task/library state in user-scoped IndexedDB. Use Electron IPC plus bundled FFmpeg for deterministic MP4 rendering, with the existing Canvas recorder as a browser fallback.

**Tech Stack:** React 19, Ant Design, Zustand, localForage, TypeScript, Vitest, Electron, ffmpeg-static, ffprobe-static/node child_process.

## Global Constraints

- Preserve unrelated dirty worktree changes.
- Do not import or copy ClipForge AGPL source.
- Keep `/video-fission` independent from the Product Detail result store.
- Product facts may only come from user text or visible product images.
- Do not ask the video model to render Chinese text, prices, logos, subtitles, or watermarks.
- All paid generation must require explicit confirmation.
- Generated release output is not committed.

---

### Task 1: Extend the Video Fission Domain Model

**Files:**
- Modify: `web/src/types/video-fission.ts`
- Modify: `web/src/lib/video-fission/plan.ts`
- Modify: `web/src/stores/use-video-fission-store.ts`
- Test: `web/src/lib/video-fission/__tests__/plan.spec.ts`

**Produces:**
- `VideoFissionVersion`
- `VideoFissionTask`
- `VideoFissionRenderSettings`
- `VideoFissionQualityReport`
- `VideoFissionMaterial`
- `VideoFissionTemplate`
- Version/task/material/template actions on `useVideoFissionStore`

### Task 2: Versioning, A/B Batches, and Budget Controls

**Files:**
- Create: `web/src/lib/video-fission/versions.ts`
- Create: `web/src/lib/video-fission/budget.ts`
- Create: `web/src/lib/video-fission/compliance.ts`
- Test: `web/src/lib/video-fission/__tests__/versions.spec.ts`
- Test: `web/src/lib/video-fission/__tests__/governance.spec.ts`

**Behavior:**
- Duplicate active design into an editable version.
- Select a version for render/generation.
- Build A/B combinations from hook copy, caption style, and BGM mood.
- Estimate shot-generation cost from model pricing metadata when available.
- Block batch generation above the configured budget ceiling.
- Flag prohibited advertising words and missing AIGC disclosure.

### Task 3: Persistent Task Center and Recovery

**Files:**
- Create: `web/src/lib/video-fission/tasks.ts`
- Create: `web/src/components/video-fission/task-center.tsx`
- Modify: `web/src/services/video-fission/generation.ts`
- Modify: `web/src/services/video-fission/storage.ts`
- Test: `web/src/lib/video-fission/__tests__/tasks.spec.ts`

**Behavior:**
- Persist task IDs, provider, model, shot, version, status, timestamps, and error.
- Recover queued/generating tasks on page load by polling existing task IDs.
- Show active, failed, and completed task history.
- Retry only failed shots, with explicit confirmation.

### Task 4: Keyframe Generation and Per-Shot Image Editing

**Files:**
- Create: `web/src/services/video-fission/keyframes.ts`
- Modify: `web/src/pages/video-fission/index.tsx`
- Modify: `web/src/components/video-fission/design-panel.tsx`
- Test: `web/src/services/video-fission/__tests__/keyframes.spec.ts`

**Behavior:**
- Generate a keyframe from source reference frame, product image, and shot prompt.
- Regenerate a single keyframe.
- Use generated keyframe as the first-frame video reference.
- Never overwrite locked shots.

### Task 5: Voiceover, Subtitles, and BGM

**Files:**
- Create: `web/src/lib/video-fission/audio.ts`
- Create: `web/src/services/video-fission/audio.ts`
- Create: `web/src/components/video-fission/audio-panel.tsx`
- Test: `web/src/lib/video-fission/__tests__/audio.spec.ts`

**Behavior:**
- Generate TTS per shot using existing `requestAudioGeneration`.
- Persist per-shot voiceover assets and durations.
- Build timed subtitle cues from shot start/duration and voiceover text.
- Upload BGM and configure volume, fade-in, fade-out, and loop.
- Produce ASS subtitles and an FFmpeg audio mix plan.

### Task 6: Desktop FFmpeg Renderer

**Files:**
- Create: `desktop/src/video-fission-renderer.js`
- Create: `desktop/test/video-fission-renderer.test.js`
- Modify: `desktop/src/main.js`
- Modify: `desktop/src/preload.js`
- Modify: `desktop/package.json`
- Create: `web/src/services/video-fission/desktop-renderer.ts`

**Behavior:**
- Accept segment buffers, trim points, subtitle text, TTS buffers, BGM buffer, and transitions over IPC.
- Write inputs to an isolated temp directory.
- Render H.264/AAC MP4 with ffmpeg.
- Use ASS subtitles for deterministic Chinese text.
- Delete temp files after completion.
- Reject arbitrary paths and shell command interpolation.
- Browser fallback remains available when Electron renderer is absent.

### Task 7: QC, Repair, and Export Presets

**Files:**
- Create: `web/src/lib/video-fission/qc.ts`
- Create: `web/src/components/video-fission/qc-panel.tsx`
- Modify: `web/src/services/video-fission/composer.ts`
- Test: `web/src/lib/video-fission/__tests__/qc.spec.ts`

**Behavior:**
- Check missing shots, locked-shot violations, empty voiceover, overflow text, budget overruns, and compliance warnings.
- Provide targeted repair actions for failed shots and empty subtitles.
- Support vertical, square, and landscape export presets.
- Record output duration, dimensions, size, and checks.

### Task 8: Material Library and Templates

**Files:**
- Create: `web/src/lib/video-fission/materials.ts`
- Create: `web/src/components/video-fission/material-library.tsx`
- Create: `web/src/lib/video-fission/templates.ts`
- Modify: `web/src/services/video-fission/storage.ts`
- Test: `web/src/lib/video-fission/__tests__/materials.spec.ts`

**Behavior:**
- Store reusable product images, BGM, logos, and reference videos.
- Apply built-in structure templates: fast hook, pain-solution, proof-heavy, unboxing, offer-close.
- Import materials into a project without duplicating bytes.
- Allow hot-topic text briefs without pretending to fetch live rankings.

### Task 9: Full Workbench UI Integration

**Files:**
- Modify: `web/src/pages/video-fission/index.tsx`
- Modify: `web/src/components/video-fission/setup-panel.tsx`
- Modify: `web/src/components/video-fission/design-panel.tsx`
- Modify: `web/src/pages/video-fission` supporting components.

**Behavior:**
- Add tabs for Design, Audio, Versions/A-B, Materials, QC, Export, and Tasks.
- Keep the editor usable at 1280px and mobile widths.
- Show recovery state, budget, QC, and render engine status.
- Preserve existing setup/design interactions.

### Task 10: Verification and Host Acceptance

**Files:**
- No new production files.

**Commands:**
- `npm --prefix web run typecheck`
- `npm --prefix web test`
- `npm --prefix web run build`
- `npm --prefix desktop run check`
- Browser flow: upload reference video/product image, generate design, generate keyframe, generate TTS, render MP4.
- Desktop flow: verify FFmpeg renderer writes a real MP4 and the web can read it back.

**Acceptance:**
- Typecheck, tests, web build, and desktop checks pass.
- At least one real local reference video and product image complete the flow.
- MP4 output is readable by independent metadata probing.
- No unrelated dirty files are overwritten or staged.
