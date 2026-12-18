"use client";

// In-browser CAD viewer.
//
// Handles two families of neutral CAD files:
//   - STL / OBJ  → parsed with three.js's built-in loaders (no WASM)
//   - STEP / STP / IGES / IGS → parsed with occt-import-js, a WASM port
//     of OpenCascade. The module is ~5 MB and is dynamic-imported so
//     the main app bundle doesn't pay for it. The .wasm binary is
//     copied to public/occt/ by scripts/copy-occt-wasm.mjs at install
//     time; the viewer's `locateFile` hook points occt at that URL.
//
// The tools (docs/plans/file-viewing.md, Stage 5): standard views and fit,
// edges drawn over the shaded model, a section plane per axis, the overall
// size, an assembly's parts list with show, hide and isolate, and on a
// mouse, point-to-point measuring, labelled approximate because the model is
// a mesh of triangles. The arithmetic lives in src/lib/cad-view.ts.
//
// Everything is torn down in the cleanup effect to keep WebGL contexts
// from leaking when the user navigates between files in the vault.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AlertTriangle, Expand, Eye, EyeOff, Loader2, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { useMediaQuery } from "@/hooks/use-media-query";
import { errorMessage as describeError, uploadFile } from "@/lib/api-client";
import { occtFormat } from "@/lib/file-preview";
import {
  STANDARD_VIEWS,
  fitDistance,
  formatLength,
  formatSize,
  partRows,
  sectionAt,
  viewDirection,
  type OcctNode,
  type PartRow,
  type SectionAxis,
  type StandardView,
} from "@/lib/cad-view";
import { cn } from "@/lib/utils";

// Loose typing for occt-import-js's dynamic module — the package
// ships no .d.ts, so we keep the surface we use to a minimum and
// describe it inline.
type OcctMesh = {
  name?: string;
  color?: [number, number, number];
  attributes: {
    position: { array: number[] };
    normal?: { array: number[] };
  };
  index: { array: number[] };
};
type OcctReadResult = {
  success: boolean;
  root?: OcctNode;
  meshes: OcctMesh[];
};
type OcctModule = {
  ReadStepFile?: (input: Uint8Array, params: unknown) => OcctReadResult;
  ReadIgesFile?: (input: Uint8Array, params: unknown) => OcctReadResult;
};

/** What a parser hands the scene: the model, its parts and whether its unit is known. */
interface Parsed {
  object: THREE.Object3D;
  /** Every mesh, in the order the parts list's `meshes` index into. */
  meshes: THREE.Mesh[];
  parts: PartRow[];
  /** STEP and IGES are read in millimetres. STL and OBJ carry no unit. */
  unitsKnown: boolean;
}

/** What the toolbar asks of the scene once it is built. */
interface SceneControl {
  setView: (view: StandardView) => void;
  fit: () => void;
  setEdges: (on: boolean) => void;
  setSection: (axis: SectionAxis | null, t: number) => void;
  setHidden: (hidden: ReadonlySet<number>) => void;
  setMeasuring: (on: boolean) => void;
}

interface CadViewerProps {
  url: string;
  fileType: string;
  className?: string;
  /** "inline" sits in the page; "window" fills the screen. */
  mode?: "inline" | "window";
  /** Inline only: open the full window. */
  onExpand?: () => void;
  /**
   * When set, enables opportunistic thumbnail capture after the first
   * successful render. The captured PNG is POSTed to
   * /api/files/[fileId]/thumbnail/set so the vault list picks it up
   * next time someone opens the folder. Pass the file id through so
   * the viewer knows where to send it, and pair with `autoCaptureThumbnail`
   * so the capture only fires for files that don't already have one.
   */
  fileId?: string;
  autoCaptureThumbnail?: boolean;
  /** Called after the first successful render (whether or not a thumbnail was captured). */
  onRendered?: () => void;
  /** Called after a successful thumbnail capture+upload, so the parent can refresh. */
  onThumbnailCaptured?: () => void;
}

const GREY = 0x9aa0a6;
const EDGE = 0x2b2f33;
const MARK = 0xdc2626;

export function CadViewer({
  url,
  fileType,
  className,
  mode = "inline",
  onExpand,
  fileId,
  autoCaptureThumbnail = false,
  onRendered,
  onThumbnailCaptured,
}: CadViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const control = useRef<SceneControl | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [model, setModel] = useState<{
    size: string;
    parts: PartRow[];
    unitsKnown: boolean;
  } | null>(null);
  const [edges, setEdges] = useState(true);
  const [section, setSection] = useState<{ axis: SectionAxis | null; t: number }>({
    axis: null,
    t: 0.5,
  });
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [partsOpen, setPartsOpen] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [measured, setMeasured] = useState<{ points: number; distance: number | null }>({
    points: 0,
    distance: null,
  });
  const touch = useMediaQuery("(pointer: coarse)");
  // Narrow: the parts list is a sheet above the toolbar. Wide: a column.
  const wide = useMediaQuery("(min-width: 640px)");

  useEffect(() => {
    // Capture the ref into a const so the narrowing survives every
    // `await` in the async `run()` below — TS widens `mountRef.current`
    // back to nullable across async boundaries otherwise.
    const mount = mountRef.current;
    if (!mount) return;
    const mountEl: HTMLDivElement = mount;
    const ext = fileType.toLowerCase();

    // Flag to suppress setState when the effect has already cleaned up
    // — fetches and dynamic imports are async, so the component may
    // unmount before they resolve.
    let cancelled = false;

    // three.js handles we'll need to dispose in cleanup.
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let frameId = 0;
    let resizeObserver: ResizeObserver | null = null;
    const disposables: { dispose: () => void }[] = [];
    const listeners: Array<() => void> = [];

    async function run() {
      try {
        setStatus("loading");
        setErrorMessage(null);

        // Step 1: fetch the file. Signed URL from the preview endpoint.
        // lint-conventions-allow: raw-fetch — a storage URL answering with
        // the model's bytes, not JSON.
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to download file (${res.status})`);
        const buffer = await res.arrayBuffer();
        if (cancelled) return;

        // Step 2: parse into a three.js Object3D depending on format.
        let parsed: Parsed;
        if (ext === "stl") {
          parsed = parseStl(buffer);
        } else if (ext === "obj") {
          parsed = parseObj(buffer);
        } else if (occtFormat(ext)) {
          parsed = await parseOcct(buffer, ext);
        } else {
          throw new Error(`Unsupported CAD format: .${ext}`);
        }
        if (cancelled) return;
        const { object, meshes } = parsed;

        // Step 3: set up the scene and render. Done AFTER parsing so
        // failed parses don't leak a renderer that the UI never uses.
        const width = mountEl.clientWidth || 640;
        const height = mountEl.clientHeight || 480;
        const sceneObj = new THREE.Scene();
        sceneObj.background = new THREE.Color(0xf5f5f5);

        // Lighting: ambient for base fill, two directionals for
        // shading that makes geometry readable from any angle.
        sceneObj.add(new THREE.AmbientLight(0xffffff, 0.6));
        const key = new THREE.DirectionalLight(0xffffff, 0.8);
        key.position.set(5, 10, 7);
        sceneObj.add(key);
        const fill = new THREE.DirectionalLight(0xffffff, 0.4);
        fill.position.set(-5, -2, -5);
        sceneObj.add(fill);

        sceneObj.add(object);

        // Edges over the shaded model: what makes a machined part
        // readable. Each mesh carries its own, so hiding a part hides its
        // edges too. Only creases sharper than 30° are drawn, not every
        // triangle's.
        const edgeMaterial = new THREE.LineBasicMaterial({ color: EDGE });
        disposables.push(edgeMaterial);
        const edgeLines: THREE.LineSegments[] = [];
        for (const mesh of meshes) {
          const geometry = new THREE.EdgesGeometry(mesh.geometry, 30);
          disposables.push(geometry);
          const lines = new THREE.LineSegments(geometry, edgeMaterial);
          mesh.add(lines);
          edgeLines.push(lines);
        }

        // Compute a bounding box so the camera can be framed to the
        // model. This is what makes "opens a file and can see it"
        // actually work — without the fit step the model either
        // clips or disappears at default zoom.
        const bbox = new THREE.Box3().setFromObject(object);
        const size = bbox.getSize(new THREE.Vector3());
        const center = bbox.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;

        const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, maxDim * 100);
        camera.near = Math.max(maxDim * 0.01, 0.01);
        camera.far = maxDim * 100;

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(width, height);
        mountEl.appendChild(renderer.domElement);
        const canvas = renderer.domElement;

        // One finger turns, two fingers zoom and pan: OrbitControls' touch
        // defaults. The mouse: left turns, wheel zooms, right pans.
        const orbit = new OrbitControls(camera, canvas);
        controls = orbit;
        orbit.enableDamping = true;
        orbit.dampingFactor = 0.1;
        orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

        const look = (view: StandardView) => {
          const { direction, up } = viewDirection(view);
          const distance = fitDistance(maxDim, camera.fov, camera.aspect);
          camera.up.set(...up);
          camera.position.copy(center).addScaledVector(new THREE.Vector3(...direction), distance);
          orbit.target.copy(center);
          camera.lookAt(center);
          camera.updateProjectionMatrix();
          orbit.update();
        };
        look("iso");

        // Fit: the whole model back in view, seen from where the camera is now.
        const fit = () => {
          const direction = camera.position.clone().sub(orbit.target);
          if (direction.lengthSq() === 0) return look("iso");
          direction.normalize();
          const distance = fitDistance(maxDim, camera.fov, camera.aspect);
          camera.position.copy(center).addScaledVector(direction, distance);
          orbit.target.copy(center);
          camera.lookAt(center);
          camera.updateProjectionMatrix();
          orbit.update();
        };

        // Section: one plane, clipping everything on the far side of it.
        const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
        let sectionAxis: SectionAxis | null = null;

        // Measuring: two picked points, each snapped to the nearest corner
        // of the triangle under the pointer.
        const markerGeometry = new THREE.SphereGeometry(maxDim * 0.008, 12, 8);
        const markerMaterial = new THREE.MeshBasicMaterial({ color: MARK, depthTest: false });
        const lineMaterial = new THREE.LineBasicMaterial({ color: MARK, depthTest: false });
        disposables.push(markerGeometry, markerMaterial, lineMaterial);
        const measureGroup = new THREE.Group();
        measureGroup.renderOrder = 999;
        sceneObj.add(measureGroup);
        let picked: THREE.Vector3[] = [];
        let measuringOn = false;

        const clearMeasure = () => {
          for (const child of [...measureGroup.children]) {
            measureGroup.remove(child);
            const line = child as THREE.Line;
            if (line.isLine) line.geometry.dispose();
          }
          picked = [];
        };

        const raycaster = new THREE.Raycaster();
        const pick = (event: PointerEvent): THREE.Vector3 | null => {
          const rect = canvas.getBoundingClientRect();
          const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
          );
          raycaster.setFromCamera(ndc, camera);
          const hits = raycaster.intersectObjects(
            meshes.filter((m) => m.visible),
            false
          );
          for (const hit of hits) {
            // A point the section has cut away is not there to measure.
            if (sectionAxis && plane.distanceToPoint(hit.point) < 0) continue;
            if (!hit.face) continue;
            const mesh = hit.object as THREE.Mesh;
            const position = mesh.geometry.getAttribute("position");
            let best: THREE.Vector3 | null = null;
            for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
              const corner = new THREE.Vector3()
                .fromBufferAttribute(position, index)
                .applyMatrix4(mesh.matrixWorld);
              if (!best || corner.distanceTo(hit.point) < best.distanceTo(hit.point)) best = corner;
            }
            return best;
          }
          return null;
        };

        // A click, not the end of a drag that turned the model.
        let downAt: { x: number; y: number } | null = null;
        const onDown = (e: PointerEvent) => {
          downAt = { x: e.clientX, y: e.clientY };
        };
        const onUp = (e: PointerEvent) => {
          if (!measuringOn || !downAt || e.button !== 0) return;
          if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
          const point = pick(e);
          if (!point) return;
          if (picked.length >= 2) clearMeasure();
          picked.push(point);
          const marker = new THREE.Mesh(markerGeometry, markerMaterial);
          marker.position.copy(point);
          marker.renderOrder = 999;
          measureGroup.add(marker);
          if (picked.length === 2) {
            const line = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(picked),
              lineMaterial
            );
            line.renderOrder = 999;
            measureGroup.add(line);
            setMeasured({ points: 2, distance: picked[0].distanceTo(picked[1]) });
          } else {
            setMeasured({ points: 1, distance: null });
          }
        };
        canvas.addEventListener("pointerdown", onDown);
        canvas.addEventListener("pointerup", onUp);
        listeners.push(() => {
          canvas.removeEventListener("pointerdown", onDown);
          canvas.removeEventListener("pointerup", onUp);
        });

        control.current = {
          setView: look,
          fit,
          setEdges: (on) => {
            for (const lines of edgeLines) lines.visible = on;
          },
          setSection: (axis, t) => {
            sectionAxis = axis;
            if (!renderer) return;
            if (!axis) {
              renderer.clippingPlanes = [];
              return;
            }
            const normal = { x: [-1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] }[axis] as [
              number,
              number,
              number,
            ];
            plane.normal.set(...normal);
            plane.constant = sectionAt(bbox.min[axis], bbox.max[axis], t);
            renderer.clippingPlanes = [plane];
          },
          setHidden: (hiddenMeshes) => {
            meshes.forEach((mesh, i) => {
              mesh.visible = !hiddenMeshes.has(i);
            });
          },
          setMeasuring: (on) => {
            measuringOn = on;
            if (!on) clearMeasure();
          },
        };

        // Render one frame synchronously before starting the loop so
        // the opportunistic thumbnail capture below sees the
        // auto-framed isometric view instead of a blank black canvas.
        renderer.render(sceneObj, camera);

        // Fire-and-forget thumbnail capture for CAD files that don't
        // already have a thumbnail. The user already paid the parse
        // cost to open the file; capturing a PNG of what they're
        // looking at is essentially free and means the vault list
        // shows the actual geometry next time anyone browses the
        // folder. Rendered at the live canvas size — the server's
        // sharp pipeline caps it at 400px anyway.
        if (autoCaptureThumbnail && fileId) {
          canvas.toBlob((blob) => {
            if (!blob || cancelled) return;
            const image = new File([blob], `${fileId}-thumbnail.png`, { type: "image/png" });
            uploadFile(`/api/files/${fileId}/thumbnail/set`, image, { field: "image" })
              .then(() => {
                if (!cancelled) onThumbnailCaptured?.();
              })
              .catch((err) => {
                // Not the person's concern: they can still see the model,
                // the folder list just gets no picture this time.
                console.warn("[CadViewer] thumbnail auto-capture failed:", describeError(err));
              });
          }, "image/png");
        }

        onRendered?.();

        const loop = () => {
          if (cancelled) return;
          orbit.update();
          renderer?.render(sceneObj, camera);
          frameId = requestAnimationFrame(loop);
        };
        loop();

        // Keep the viewport sized to the container. ResizeObserver
        // handles detail-panel resizing without a window-wide listener.
        resizeObserver = new ResizeObserver(() => {
          if (!renderer) return;
          const w = mountEl.clientWidth || 640;
          const h = mountEl.clientHeight || 480;
          renderer.setSize(w, h);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        });
        resizeObserver.observe(mountEl);

        // Collect geometries/materials for dispose-on-unmount. We walk
        // the parsed object since the loaders don't hand us a flat
        // list.
        object.traverse((obj) => {
          const maybeMesh = obj as THREE.Mesh;
          if (maybeMesh.geometry) disposables.push(maybeMesh.geometry);
          const mat = maybeMesh.material;
          if (Array.isArray(mat)) for (const m of mat) disposables.push(m);
          else if (mat) disposables.push(mat);
        });

        if (!cancelled) {
          setModel({
            size: formatSize(size, parsed.unitsKnown),
            parts: parsed.parts,
            unitsKnown: parsed.unitsKnown,
          });
          setStatus("ready");
        }
      } catch (err) {
        if (cancelled) return;
        console.error("[CadViewer] failed to render:", err);
        setErrorMessage(err instanceof Error ? err.message : "Unknown error");
        setStatus("error");
      }
    }

    void run();

    return () => {
      cancelled = true;
      control.current = null;
      if (frameId) cancelAnimationFrame(frameId);
      if (resizeObserver) resizeObserver.disconnect();
      for (const remove of listeners) remove();
      if (controls) controls.dispose();
      const seen = new Set<{ dispose: () => void }>();
      for (const d of disposables) {
        if (seen.has(d)) continue;
        seen.add(d);
        try {
          d.dispose();
        } catch {
          /* ignore dispose errors */
        }
      }
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
      }
      // Null out references so the GC can reclaim the scene graph.
      renderer = null;
      controls = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fileId, autoCaptureThumbnail, onRendered, onThumbnailCaptured omitted: adding them would re-init the 3D scene on every render
  }, [url, fileType]);

  // The toolbar's state, applied to the scene once it exists and on every change.
  useEffect(() => {
    control.current?.setEdges(edges);
  }, [edges, status]);
  useEffect(() => {
    control.current?.setSection(section.axis, section.t);
  }, [section, status]);
  useEffect(() => {
    control.current?.setHidden(hidden);
  }, [hidden, status]);
  useEffect(() => {
    control.current?.setMeasuring(measuring);
  }, [measuring, status]);

  const toggleMeasuring = useCallback(() => {
    setMeasuring((on) => !on);
    setMeasured({ points: 0, distance: null });
  }, []);

  const parts = model?.parts ?? [];
  const meshCount = parts.reduce((n, r) => Math.max(n, ...r.meshes.map((m) => m + 1)), 0);

  return (
    // One finger orbits the model. In the vault's phone sheet that same drag
    // would otherwise swipe the sheet closed, so the sheet leaves it alone.
    <div
      data-base-ui-swipe-ignore=""
      className={cn(
        "relative overflow-hidden bg-fill",
        mode === "inline" ? "min-h-100 rounded-xl" : "h-full",
        className
      )}
    >
      <div ref={mountRef} className="absolute inset-0" />
      {status === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Loading 3D model…</p>
        </div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80 p-4 text-center">
          <AlertTriangle className="w-5 h-5 text-destructive" />
          <p className="text-sm font-medium">Couldn&apos;t render this model</p>
          <p className="text-xs text-muted-foreground max-w-sm">
            {errorMessage ||
              "The file could be empty, corrupted, or a format variant the viewer doesn't recognize."}
          </p>
        </div>
      )}
      {status === "ready" && model && (
        <>
          {/* What the model measures, and how to move it. */}
          <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start justify-between gap-1 text-2xs">
            <span className="rounded bg-card/90 px-2 py-0.5 tabular-nums shadow-soft">
              {model.size}
            </span>
            <span className="rounded bg-card/90 px-2 py-0.5 text-muted-foreground shadow-soft">
              {measuring
                ? measured.points === 1
                  ? "Click a second point"
                  : measured.points === 2
                    ? "Click to measure again"
                    : "Click two points to measure"
                : touch
                  ? "One finger turns · two fingers zoom and pan"
                  : "Drag to turn · scroll to zoom · right-drag to pan"}
            </span>
          </div>

          {measuring && measured.distance !== null && (
            <div className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 rounded bg-card px-2 py-1 text-xs font-medium tabular-nums shadow-soft">
              {formatLength(measured.distance, model.unitsKnown)}
              <span className="ml-1.5 font-normal text-muted-foreground">approximate</span>
            </div>
          )}

          {partsOpen && parts.length > 0 && wide && (
            <PartsList
              parts={parts}
              hidden={hidden}
              onHidden={setHidden}
              meshCount={meshCount}
              onClose={() => setPartsOpen(false)}
              className="absolute top-10 right-2 bottom-14 z-10 w-64"
            />
          )}

          <Toolbar
            sheet={
              partsOpen && parts.length > 0 && !wide ? (
                <PartsList
                  parts={parts}
                  hidden={hidden}
                  onHidden={setHidden}
                  meshCount={meshCount}
                  onClose={() => setPartsOpen(false)}
                  className="max-h-64"
                />
              ) : null
            }
            touch={touch}
            edges={edges}
            onEdges={() => setEdges((on) => !on)}
            section={section}
            onSection={setSection}
            hasParts={parts.length > 0}
            partsOpen={partsOpen}
            onParts={() => setPartsOpen((open) => !open)}
            measuring={measuring}
            onMeasure={toggleMeasuring}
            onView={(view) => control.current?.setView(view)}
            onFit={() => control.current?.fit()}
            onExpand={mode === "inline" ? onExpand : undefined}
          />
        </>
      )}
    </div>
  );
}

// ─── Toolbar ─────────────────────────────────────────────────────────

/** A thumb can hit these on a touch screen (docs/decisions/ios-design.md). */
const TOOL = "h-7 px-2 text-xs pointer-coarse:h-10";

function Toolbar({
  sheet,
  touch,
  edges,
  onEdges,
  section,
  onSection,
  hasParts,
  partsOpen,
  onParts,
  measuring,
  onMeasure,
  onView,
  onFit,
  onExpand,
}: {
  /** On a narrow screen, the parts list, which sits above the tools. */
  sheet: React.ReactNode;
  touch: boolean;
  edges: boolean;
  onEdges: () => void;
  section: { axis: SectionAxis | null; t: number };
  onSection: (next: { axis: SectionAxis | null; t: number }) => void;
  hasParts: boolean;
  partsOpen: boolean;
  onParts: () => void;
  measuring: boolean;
  onMeasure: () => void;
  onView: (view: StandardView) => void;
  onFit: () => void;
  onExpand?: () => void;
}) {
  const nextAxis: Record<string, SectionAxis | null> = { none: "x", x: "y", y: "z", z: null };
  return (
    <div className="absolute inset-x-2 bottom-2 flex flex-col gap-1">
      {sheet}
      {section.axis && (
        <label className="flex items-center gap-2 self-center rounded-lg bg-card px-3 py-1 text-xs shadow-soft">
          <span className="text-muted-foreground">Cut along {section.axis.toUpperCase()}</span>
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(section.t * 1000)}
            aria-label={`Section position along ${section.axis.toUpperCase()}`}
            onChange={(e) => onSection({ ...section, t: Number(e.target.value) / 1000 })}
            className="w-40 accent-primary"
          />
        </label>
      )}
      <div
        role="toolbar"
        aria-label="3D view tools"
        className="flex flex-wrap items-center justify-center gap-0.5 self-center rounded-lg bg-card p-1 shadow-soft"
      >
        {STANDARD_VIEWS.map((v) => (
          <Button
            key={v.id}
            variant="ghost"
            size="sm"
            className={TOOL}
            onClick={() => onView(v.id)}
          >
            {v.label}
          </Button>
        ))}
        <Button variant="ghost" size="sm" className={TOOL} onClick={onFit}>
          Fit
        </Button>
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
        <Button
          variant={edges ? "secondary" : "ghost"}
          size="sm"
          className={TOOL}
          aria-pressed={edges}
          onClick={onEdges}
        >
          Edges
        </Button>
        <Button
          variant={section.axis ? "secondary" : "ghost"}
          size="sm"
          className={TOOL}
          aria-pressed={section.axis !== null}
          title="Cut the model along X, then Y, then Z, then off"
          onClick={() => onSection({ axis: nextAxis[section.axis ?? "none"], t: 0.5 })}
        >
          {section.axis ? `Section ${section.axis.toUpperCase()}` : "Section"}
        </Button>
        {hasParts && (
          <Button
            variant={partsOpen ? "secondary" : "ghost"}
            size="sm"
            className={TOOL}
            aria-pressed={partsOpen}
            onClick={onParts}
          >
            Parts
          </Button>
        )}
        {/* Measuring needs a pointer that does not cover the point it picks. */}
        {!touch && (
          <Button
            variant={measuring ? "secondary" : "ghost"}
            size="sm"
            className={TOOL}
            aria-pressed={measuring}
            onClick={onMeasure}
          >
            Measure
          </Button>
        )}
        {onExpand && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="pointer-coarse:size-10"
            aria-label="Open full window"
            onClick={onExpand}
          >
            <Expand />
          </Button>
        )}
      </div>
    </div>
  );
}

/** An assembly's parts, each shown or hidden, or shown alone. */
function PartsList({
  parts,
  hidden,
  onHidden,
  meshCount,
  onClose,
  className,
}: {
  parts: PartRow[];
  hidden: ReadonlySet<number>;
  onHidden: (next: ReadonlySet<number>) => void;
  meshCount: number;
  onClose: () => void;
  className?: string;
}) {
  const isShown = (row: PartRow) => row.meshes.some((m) => !hidden.has(m));
  const toggle = (row: PartRow) => {
    const next = new Set(hidden);
    if (isShown(row)) for (const m of row.meshes) next.add(m);
    else for (const m of row.meshes) next.delete(m);
    onHidden(next);
  };
  const only = (row: PartRow) => {
    const keep = new Set(row.meshes);
    onHidden(new Set(Array.from({ length: meshCount }, (_, i) => i).filter((i) => !keep.has(i))));
  };

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-lg bg-card text-xs shadow-soft",
        className
      )}
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <span className="flex-1 font-medium">Parts ({parts.length})</span>
        <Button
          variant="ghost"
          size="sm"
          className={TOOL}
          disabled={hidden.size === 0}
          onClick={() => onHidden(new Set())}
        >
          Show all
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-10"
          aria-label="Close the parts list"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto py-1">
        {parts.map((row) => {
          const shown = isShown(row);
          return (
            <li
              key={row.id}
              className="flex items-center gap-1 pr-1"
              style={{ paddingLeft: 4 + row.depth * 12 }}
            >
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 pointer-coarse:size-10"
                aria-label={shown ? `Hide ${row.name}` : `Show ${row.name}`}
                aria-pressed={!shown}
                onClick={() => toggle(row)}
              >
                {shown ? <Eye /> : <EyeOff className="text-muted-foreground" />}
              </Button>
              <MiddleTruncate
                text={row.name}
                className={cn("min-w-0 flex-1", !shown && "text-muted-foreground")}
              />
              <Button
                variant="ghost"
                size="sm"
                className="h-6 shrink-0 px-1.5 text-2xs pointer-coarse:h-10"
                aria-label={`Show only ${row.name}`}
                onClick={() => only(row)}
              >
                Only
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─── Full window ─────────────────────────────────────────────────────

/**
 * The model over everything, closed with the button or Esc: the 3D
 * counterpart of the PDF window. An overlay rather than the browser's
 * full-screen mode, which an iPhone allows for video only.
 */
export function CadWindow({
  fileName,
  isPreliminary = false,
  preliminaryLabel,
  onClose,
  ...viewer
}: Omit<CadViewerProps, "mode" | "onExpand" | "className"> & {
  fileName: string;
  isPreliminary?: boolean;
  /** The label stamped on a preliminary document (file-viewer's PRELIMINARY_LABEL). */
  preliminaryLabel?: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div className="flex shrink-0 items-center gap-1 bg-card px-2 py-1.5 shadow-soft">
        <MiddleTruncate text={fileName} className="min-w-0 flex-1 text-sm font-medium" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-10"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {isPreliminary && (
        <div className="shrink-0 bg-destructive/10 px-3 py-1 text-center text-2xs font-medium text-destructive">
          {preliminaryLabel}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <CadViewer {...viewer} mode="window" className="absolute inset-0" />
      </div>
    </div>,
    document.body
  );
}

// ─── Parsers ─────────────────────────────────────────────────────────

function greyMaterial(color?: [number, number, number]): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({
    color: color ? new THREE.Color(color[0], color[1], color[2]) : GREY,
    specular: 0x222222,
    shininess: 30,
    flatShading: false,
    // Both sides: a section cut shows the inside of the faces it opens.
    side: THREE.DoubleSide,
    // Pushed back a little so the edges drawn over it are not hidden in it.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function parseStl(buffer: ArrayBuffer): Parsed {
  const geometry = new STLLoader().parse(buffer);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, greyMaterial());
  return { object: mesh, meshes: [mesh], parts: [], unitsKnown: false };
}

function parseObj(buffer: ArrayBuffer): Parsed {
  const text = new TextDecoder().decode(buffer);
  const group = new OBJLoader().parse(text);
  // OBJ loader leaves meshes with whatever materials the file
  // referenced — often none in raw engineering dumps. Assign the same
  // neutral phong so rendering is consistent with the STL branch.
  const material = greyMaterial();
  const meshes: THREE.Mesh[] = [];
  group.traverse((obj) => {
    const maybeMesh = obj as THREE.Mesh;
    if (maybeMesh.isMesh) {
      maybeMesh.material = material;
      meshes.push(maybeMesh);
    }
  });
  return { object: group, meshes, parts: [], unitsKnown: false };
}

async function parseOcct(buffer: ArrayBuffer, ext: string): Promise<Parsed> {
  // Dynamic import keeps the 5 MB WASM module out of the main client
  // bundle. Only fires when the user opens a STEP/IGES file.
  const occtImport = (await import("occt-import-js")).default;
  // occt-import-js is an Emscripten module; call the factory with a
  // locateFile override pointing at the public/ copy of the .wasm so
  // the browser can find it at a stable URL instead of Next.js's
  // hashed asset path.
  const occt = (await occtImport({
    locateFile: (path: string) => {
      if (path.endsWith(".wasm")) return "/occt/occt-import-js.wasm";
      return path;
    },
  })) as OcctModule;

  const input = new Uint8Array(buffer);
  const isStep = occtFormat(ext) === "step";
  // Millimetres, asked for by name: the importer converts to the unit it
  // is given and does not report the file's own.
  const params = { linearUnit: "millimeter" };
  const result = isStep ? occt.ReadStepFile?.(input, params) : occt.ReadIgesFile?.(input, params);

  if (!result || !result.success) {
    throw new Error(
      `occt-import-js couldn't parse this ${ext.toUpperCase()} file — the model may use unsupported entities.`
    );
  }
  if (!result.meshes || result.meshes.length === 0) {
    throw new Error("File parsed, but contained no renderable meshes.");
  }

  // Each mesh from occt is already triangulated. Convert to
  // three.js BufferGeometry and group them together. A mesh keeps the
  // colour the file gave it.
  const group = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  for (const mesh of result.meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(mesh.attributes.position.array), 3)
    );
    if (mesh.attributes.normal?.array) {
      geometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(new Float32Array(mesh.attributes.normal.array), 3)
      );
    }
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.index.array), 1));
    if (!mesh.attributes.normal?.array) geometry.computeVertexNormals();
    const object = new THREE.Mesh(geometry, greyMaterial(mesh.color));
    object.name = mesh.name ?? "";
    group.add(object);
    meshes.push(object);
  }
  return {
    object: group,
    meshes,
    parts: partRows(
      result.root,
      result.meshes.map((m) => m.name ?? "")
    ),
    unitsKnown: true,
  };
}
