import React, { useEffect, useRef, useState } from "react";
import { arrowGeometry, arrowToSvg } from "./arrow.ts";

export default function App() {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const [tool, setTool] = useState(null); // null => Move (pan), or 'arrow' | 'arrowText'
  const [sidebarPage, setSidebarPage] = useState('home');
  const [fileName, setFileName] = useState("iGeeksBlog Image");

  // Image state
  const [imgSrc, setImgSrc] = useState("");
  const [imgW, setImgW] = useState(0);
  const [imgH, setImgH] = useState(0);
  const [imgNW, setImgNW] = useState(0); // natural width
  const [imgNH, setImgNH] = useState(0); // natural height
  const [imgPos, setImgPos] = useState({ x: 0, y: 0 }); // content coords
  const [otherImages, setOtherImages] = useState([]); // additional images placed beside primary [{id, src, w,h, nw,nh, x,y}]

  // View (pan/zoom) state
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [baseScale, setBaseScale] = useState(1);

  // Drag & drop overlay state
  const [isDropping, setIsDropping] = useState(false);

  // Drawing state
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const imgStartRef = useRef({ x: 0, y: 0 });

  const [isDrawing, setIsDrawing] = useState(false);
  const [tempArrow, setTempArrow] = useState(null); // {start, end, options}
  const [labelEditor, setLabelEditor] = useState(null);
  const labelInputRef = useRef(null);

  // Pointer smoothing
  const smoothedPointerRef = useRef(null);

  /** Arrows are stored in image-local coordinates. */
  const [arrows, setArrows] = useState([]); // {id, start, end, options, color}
  const [labels, setLabels] = useState([]);
  // Rectangles (image-local coordinates)
  // Each: { id, x, y, w, h, color, thickness, fill }
  const [rects, setRects] = useState([]);
  const [tempRect, setTempRect] = useState(null); // { start, end, color, thickness, fill }
  // Auto-numbering for Arrow + Text
  const [labelCounter, setLabelCounter] = useState(1);
  // Label size (scales badge + text)
  const [labelScale, setLabelScale] = useState(1);
  const [labelScaleInput, setLabelScaleInput] = useState("100");

  // Settings
  const [strokeColor, setStrokeColor] = useState("#ff2d55");
  const [strokeWidth, setStrokeWidth] = useState(12); // New default thickness
  const [strokeWidthInput, setStrokeWidthInput] = useState("12");

  // --- Helpers ---
  const V_MARGIN = 40;
  const H_MARGIN = 40;
  const IMG_GAP = 0; // no space between images per requirement
  const hasAnyImage = !!imgSrc || otherImages.length > 0;

  // Image fit options
  const [fitMode, setFitMode] = useState('original'); // 'original' | 'custom' | 'specific'
  const [customHeight, setCustomHeight] = useState(400);
  const [fitRefId, setFitRefId] = useState('primary');

  const reflowPositions = (primaryW, startX = imgPos.x) => {
    let x = startX + primaryW;
    setOtherImages((prev) => prev.map((o, i) => {
      const n = { ...o, x };
      x += o.w + IMG_GAP;
      return n;
    }));
  };

  const applyFit = () => {
    if (!hasAnyImage) return;
    if (fitMode === 'original') {
      setImgW(imgNW); setImgH(imgNH);
      setOtherImages((prev) => prev.map((o) => ({ ...o, w: o.nw, h: o.nh })));
      setTimeout(() => { reflowPositions(imgNW); fitToCanvas(); }, 0);
      return;
    }
    if (fitMode === 'custom') {
      const H = Math.max(1, Math.round(customHeight));
      const pw = Math.round(imgNW * (H / Math.max(1, imgNH)));
      setImgW(pw); setImgH(H);
      setOtherImages((prev) => prev.map((o) => {
        const w = Math.round(o.nw * (H / Math.max(1, o.nh)));
        return { ...o, w, h: H };
      }));
      setTimeout(() => { reflowPositions(pw); fitToCanvas(); }, 0);
      return;
    }
    // specific
    let refH = imgNH;
    if (fitRefId && fitRefId !== 'primary') {
      const ref = otherImages.find((o) => o.id === fitRefId);
      if (ref) refH = ref.nh;
    }
    const pw = Math.round(imgNW * (refH / Math.max(1, imgNH)));
    setImgW(pw); setImgH(refH);
    setOtherImages((prev) => prev.map((o) => {
      const w = Math.round(o.nw * (refH / Math.max(1, o.nh)));
      return { ...o, w, h: refH };
    }));
    setTimeout(() => { reflowPositions(pw); fitToCanvas(); }, 0);
  };

  const getContentPoint = (e) => {
    const svg = containerRef.current?.querySelector("svg");
    const rect = svg?.getBoundingClientRect();
    const cx = e.clientX - (rect?.left || 0);
    const cy = e.clientY - (rect?.top || 0);
    const x = (cx - view.tx) / view.scale;
    const y = (cy - view.ty) / view.scale;
    return { x, y, cx, cy };
  };

  const toImageCoords = (p) => ({ x: p.x - imgPos.x, y: p.y - imgPos.y });
  const fromImageCoords = (p) => ({ x: p.x + imgPos.x, y: p.y + imgPos.y });

  const computeFit = (vw, vh, iw, ih) => {
    const s = Math.min((vw - H_MARGIN * 2) / Math.max(1, iw), (vh - V_MARGIN * 2) / Math.max(1, ih));
    const tx = (vw - iw * s) / 2;
    const ty = (vh - ih * s) / 2;
    return { scale: s, tx, ty };
  };

  const fitToCanvas = () => {
    const svg = containerRef.current?.querySelector("svg");
    if (!svg || !hasAnyImage) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // Compute combined gallery bounds (sum widths + gaps, max height)
    let totalW = 0;
    let totalH = 0;
    if (imgSrc) {
      totalW += imgW;
      totalH = Math.max(totalH, imgH);
    }
    otherImages.forEach((im) => {
      totalW += im.w;
      totalH = Math.max(totalH, im.h);
    });
    const gaps = (imgSrc ? otherImages.length : Math.max(0, otherImages.length - 1)) * IMG_GAP;
    totalW += gaps;
    const { scale, tx, ty } = computeFit(rect.width, rect.height, totalW || 1, totalH || 1);
    setImgPos({ x: 0, y: 0 });
    setBaseScale(scale);
    setView({ scale, tx, ty });
  };

  const handleFile = async (file) => {
    if (!file || !file.type?.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        if (!imgSrc) {
          setImgSrc(img.src);
          setImgNW(img.width);
          setImgNH(img.height);
          setImgW(img.width);
          setImgH(img.height);
          setImgPos({ x: 0, y: 0 });
          setOtherImages([]);
          setArrows([]);
          setLabels([]);
          setRects([]);
          setFitRefId('primary');
        } else {
          setOtherImages((prev) => {
            const id = Date.now().toString() + Math.random().toString(16).slice(2);
            const sumPrev = prev.reduce((acc, it) => acc + it.w, imgW);
            const x = imgPos.x + sumPrev + (prev.length > 0 || imgSrc ? IMG_GAP : 0);
            const y = imgPos.y;
            return [...prev, { id, src: img.src, w: img.width, h: img.height, nw: img.width, nh: img.height, x, y }];
          });
        }
        setTimeout(() => { applyFit(); }, 0);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const onResize = () => hasAnyImage && fitToCanvas();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [imgSrc, otherImages.length]);

  useEffect(() => {
    if (hasAnyImage) {
      requestAnimationFrame(fitToCanvas);
    }
  }, [imgSrc, imgW, imgH, otherImages.length]);

  // Re-apply fit when fit options change
  useEffect(() => {
    applyFit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitMode, customHeight, fitRefId]);

  // --- Mouse Handlers ---
  const onMouseDown = (e) => {
    if (!hasAnyImage) return;
    const p = getContentPoint(e);

    if (!tool) {
      setIsDraggingImage(true);
      dragStartRef.current = p;
      imgStartRef.current = { ...imgPos };
      return;
    }

    if (tool === "arrow" || tool === "arrowText") {
      const start = toImageCoords(p);
      smoothedPointerRef.current = start;
      setTempArrow({
        start,
        end: start,
        options: { thickness: strokeWidth },
        color: strokeColor,
      });
      setIsDrawing(true);
    }

    if (tool === "rect" || tool === "rectOutline") {
      const start = toImageCoords(p);
      setTempRect({
        start,
        end: start,
        color: strokeColor,
        thickness: strokeWidth,
        fill: tool === "rect",
      });
      setIsDrawing(true);
    }
  };

  const onMouseMove = (e) => {
    const p = getContentPoint(e);
    if (isDraggingImage) {
      const dx = p.x - dragStartRef.current.x;
      const dy = p.y - dragStartRef.current.y;
      const nextX = imgStartRef.current.x + dx;
      const nextY = imgStartRef.current.y + dy;
      const ddx = nextX - imgPos.x;
      const ddy = nextY - imgPos.y;
      setImgPos({ x: nextX, y: nextY });
      // Move other images by same delta to keep layout together
      if (otherImages.length) {
        setOtherImages((prev) => prev.map((im) => ({ ...im, x: im.x + ddx, y: im.y + ddy })));
      }
      return;
    }

    if (isDrawing && tempArrow) {
      let currentPos = toImageCoords(p);
      const smoothed = {
        x: 0.25 * currentPos.x + 0.75 * smoothedPointerRef.current.x,
        y: 0.25 * currentPos.y + 0.75 * smoothedPointerRef.current.y,
      };
      smoothedPointerRef.current = smoothed;

      if (e.shiftKey) {
        const dx = smoothed.x - tempArrow.start.x;
        const dy = smoothed.y - tempArrow.start.y;
        const angle = Math.atan2(dy, dx);
        const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
        const dist = Math.hypot(dx, dy);
        smoothed.x = tempArrow.start.x + dist * Math.cos(snappedAngle);
        smoothed.y = tempArrow.start.y + dist * Math.sin(snappedAngle);
      }

      setTempArrow({ ...tempArrow, end: smoothed });
    }

    if (isDrawing && tempRect) {
      let current = toImageCoords(p);
      if (e.shiftKey) {
        const dx = current.x - tempRect.start.x;
        const dy = current.y - tempRect.start.y;
        const s = Math.sign(dx || 1) * Math.min(Math.abs(dx), Math.abs(dy || dx));
        current = { x: tempRect.start.x + s, y: tempRect.start.y + Math.sign(dy || 1) * Math.abs(s) };
      }
      setTempRect({ ...tempRect, end: current });
    }
  };

  const onMouseUp = () => {
    setIsDraggingImage(false);
    if (isDrawing && tempArrow) {
      const finalArrow = {
        ...tempArrow,
        id: Date.now().toString(),
      };
      if (Math.hypot(finalArrow.end.x - finalArrow.start.x, finalArrow.end.y - finalArrow.start.y) > 5) {
        setArrows((prev) => [...prev, finalArrow]);
        if (tool === "arrowText") {
          // Create a label at the base of the arrow with auto-incremented number
          const newLabel = {
            id: `${finalArrow.id}-label`,
            arrowId: finalArrow.id,
            x: finalArrow.start.x,
            y: finalArrow.start.y,
            text: String(labelCounter),
          };
          setLabels((prev) => [...prev, newLabel]);
          setLabelCounter((n) => n + 1);
        }
      }
      setTempArrow(null);
      setIsDrawing(false);
    }

    if (isDrawing && tempRect) {
      const { start, end, color, thickness, fill } = tempRect;
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const w = Math.abs(end.x - start.x);
      const h = Math.abs(end.y - start.y);
      if (w > 3 && h > 3) {
        const rect = { id: `${Date.now()}-r`, x, y, w, h, color, thickness, fill };
        setRects((prev) => [...prev, rect]);
      }
      setTempRect(null);
      setIsDrawing(false);
    }
  };

  // --- Zoom ---
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const zoomAt = (cx, cy, nextScale) => {
    const s0 = view.scale;
    const s1 = clamp(nextScale, baseScale * 0.1, baseScale * 12);
    if (s1 === s0) return;
    const tx1 = cx - ((cx - view.tx) / s0) * s1;
    const ty1 = cy - ((cy - view.ty) / s0) * s1;
    setView({ scale: s1, tx: tx1, ty: ty1 });
  };

  const onWheel = (e) => {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    e.preventDefault();
    const { cx, cy } = getContentPoint(e);
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    zoomAt(cx, cy, view.scale * factor);
  };

  const zoomIn = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    zoomAt(rect.width / 2, rect.height / 2, view.scale * 1.2);
  };
  const zoomOut = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    zoomAt(rect.width / 2, rect.height / 2, view.scale / 1.2);
  };

  // --- Export ---
  const handleSave = async () => {
    if (!hasAnyImage) return;
    // Load all images
    const primary = imgSrc ? new Image() : null;
    const others = otherImages.map(() => new Image());
    await Promise.all([
      ...(primary ? [new Promise((res) => { primary.onload = res; primary.src = imgSrc; })] : []),
      ...others.map((imEl, i) => new Promise((res) => { imEl.onload = res; imEl.src = otherImages[i].src; })),
    ]);

    // Compute current-layout bounds
    let minLeft = Infinity, minTop = Infinity, maxRight = -Infinity, maxBottom = -Infinity;
    if (imgSrc) {
      minLeft = Math.min(minLeft, imgPos.x);
      minTop = Math.min(minTop, imgPos.y);
      maxRight = Math.max(maxRight, imgPos.x + imgW);
      maxBottom = Math.max(maxBottom, imgPos.y + imgH);
    }
    otherImages.forEach((im) => {
      minLeft = Math.min(minLeft, im.x);
      minTop = Math.min(minTop, im.y);
      maxRight = Math.max(maxRight, im.x + im.w);
      maxBottom = Math.max(maxBottom, im.y + im.h);
    });
    if (!isFinite(minLeft)) { minLeft = 0; minTop = 0; maxRight = 1; maxBottom = 1; }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(maxRight - minLeft));
    canvas.height = Math.max(1, Math.ceil(maxBottom - minTop));
    const ctx = canvas.getContext("2d");

    // Background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw images (all first), then borders on top so seams have borders
    if (primary) {
      ctx.drawImage(primary, imgPos.x - minLeft, imgPos.y - minTop, imgW, imgH);
    }
    others.forEach((imEl, i) => {
      const m = otherImages[i];
      ctx.drawImage(imEl, m.x - minLeft, m.y - minTop, m.w, m.h);
    });
    // Borders on top, no inset, so border covers seams too
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#7a7a7a";
    if (primary) ctx.strokeRect(imgPos.x - minLeft, imgPos.y - minTop, imgW, imgH);
    otherImages.forEach((m) => {
      ctx.strokeRect(m.x - minLeft, m.y - minTop, m.w, m.h);
    });

    // Draw arrows (translate by primary image offset)
    ctx.save();
    ctx.translate(imgPos.x - minLeft, imgPos.y - minTop);
    // Draw arrows
    arrows.forEach((a) => {
      const geo = arrowGeometry(a.start, a.end, a.options);
      ctx.strokeStyle = a.color;
      ctx.fillStyle = a.color;
      ctx.lineWidth = a.options.thickness;
      ctx.lineCap = "round";

      if (geo.triangleOnly) {
        const [p1, p2, p3] = geo.head;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();
        ctx.fill();
      } else {
        const [s1, s2] = geo.shaft;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();

        const [h1, h2, h3] = geo.head;
        ctx.beginPath();
        ctx.moveTo(h1.x, h1.y);
        ctx.lineTo(h2.x, h2.y);
        ctx.lineTo(h3.x, h3.y);
        ctx.closePath();
        ctx.fill();

        if (geo.head2) {
          const [h2_1, h2_2, h2_3] = geo.head2;
          ctx.beginPath();
          ctx.moveTo(h2_1.x, h2_1.y);
          ctx.lineTo(h2_2.x, h2_2.y);
          ctx.lineTo(h2_3.x, h2_3.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    });

    // Draw rectangles
    rects.forEach((r) => {
      if (r.fill) {
        ctx.fillStyle = r.color + '55';
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      ctx.lineWidth = r.thickness;
      ctx.strokeStyle = r.color;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    });

    // Draw labels as colored circles matching arrow color
    const arrowById = new Map(arrows.map((a) => [a.id, a]));
    labels.forEach((l) => {
      const fs = 16 * labelScale;
      ctx.font = `${fs}px Inter, system-ui, -apple-system, Segoe UI, Roboto`;
      const paddingX = 8;
      const metrics = ctx.measureText(l.text);
      const tw = Math.ceil(metrics.width);
      const baseR = Math.max(12, Math.ceil(tw / 2 + paddingX));
      const r = baseR; // tw is already measured at scaled font
      const cx = l.x; // center at arrow base
      const cy = l.y; // center at arrow base

      const col = arrowById.get(l.arrowId)?.color || "#ff2d55";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(l.text, cx, cy);
    });
    ctx.restore();

    const href = canvas.toDataURL("image/jpeg", 0.92);
    const a = document.createElement("a");
    a.download = `${fileName || "image"}.jpg`;
    a.href = href;
    a.click();
  };

  function roundRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  // --- Misc ---
  const clampWidth = (v) => Math.max(1, Math.min(100, v || 1));
  const setWidthAndSync = (v) => {
    const c = clampWidth(v);
    setStrokeWidth(c);
    setStrokeWidthInput(String(c));
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !labelEditor) {
        setTool(null);
        setSidebarPage("home");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [labelEditor]);

  // Disable browser zoom (keyboard, ctrl+wheel, Safari pinch)
  useEffect(() => {
    const blockZoomKeys = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "-" || e.key === "=" || e.key === "0")) {
        e.preventDefault();
      }
    };
    const blockCtrlWheel = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    const blockGesture = (e) => {
      e.preventDefault();
    };

    window.addEventListener("keydown", blockZoomKeys, { passive: false });
    window.addEventListener("wheel", blockCtrlWheel, { passive: false });
    window.addEventListener("gesturestart", blockGesture);
    window.addEventListener("gesturechange", blockGesture);
    window.addEventListener("gestureend", blockGesture);

    return () => {
      window.removeEventListener("keydown", blockZoomKeys);
      window.removeEventListener("wheel", blockCtrlWheel);
      window.removeEventListener("gesturestart", blockGesture);
      window.removeEventListener("gesturechange", blockGesture);
      window.removeEventListener("gestureend", blockGesture);
    };
  }, []);

  const percent = Math.round((view.scale / baseScale) * 100);

  const renderArrow = (arrow) => {
    const geo = arrowGeometry(arrow.start, arrow.end, arrow.options);
    const svg = arrowToSvg(geo, { snap: true });
    const g = fromImageCoords({x:0, y:0});

    return (
      <g key={arrow.id} transform={`translate(${g.x} ${g.y})`}>
        <path d={svg.shaft} stroke={arrow.color} strokeWidth={arrow.options.thickness} fill="none" strokeLinecap="round" />
        <path d={svg.head} fill={arrow.color} />
      </g>
    );
  };

  const renderRect = (r) => {
    const g = fromImageCoords({ x: 0, y: 0 });
    return (
      <g key={r.id} transform={`translate(${g.x} ${g.y})`}>
        <rect
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill={r.fill ? `${r.color}55` : "none"}
          stroke={r.color}
          strokeWidth={r.thickness}
        />
      </g>
    );
  };

  // --- Labels (render + edit) ---
  const labelFontSize = 16;
  const labelPaddingX = 8;
  const labelPaddingY = 6;

  const openLabelEditor = (label) => {
    setLabelEditor({ labelId: label.id, arrowId: label.arrowId, x: label.x, y: label.y, text: label.text });
    setTimeout(() => {
      labelInputRef.current?.focus();
      labelInputRef.current?.select();
    }, 0);
  };

  const commitLabelEdit = () => {
    if (!labelEditor) return;
    const val = labelEditor.text?.trim() ?? "";
    if (!val) {
      // Empty -> remove label
      setLabels((prev) => prev.filter((l) => l.id !== labelEditor.labelId));
    } else {
      setLabels((prev) => prev.map((l) => (l.id === labelEditor.labelId ? { ...l, text: val } : l)));
    }
    setLabelEditor(null);
  };

  const renderLabel = (l) => {
    const g = fromImageCoords({ x: 0, y: 0 });
    const arrowForLabel = arrows.find((a) => a.id === l.arrowId);
    const color = arrowForLabel?.color || "#ff2d55";
    // Estimate text width to pick a radius
    const digits = String(l.text || "").length || 1;
    const baseTextW = Math.max(10, digits * 9);
    const baseR = Math.max(12, Math.ceil(baseTextW / 2 + labelPaddingX));
    const r = baseR * labelScale;
    const fs = labelFontSize * labelScale;
    const cx = l.x; // center at arrow base
    const cy = l.y; // center at arrow base

    return (
      <g key={l.id} transform={`translate(${g.x} ${g.y})`}>
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={color}
          onClick={() => openLabelEditor(l)}
          onDoubleClick={() => openLabelEditor(l)}
          style={{ cursor: 'text' }}
        />
        <text
          x={cx}
          y={cy}
          fontFamily="Inter, system-ui, -apple-system, Segoe UI, Roboto"
          fontSize={fs}
          fill="#ffffff"
          textAnchor="middle"
          dominantBaseline="middle"
          style={{ cursor: 'text', userSelect: 'none' }}
          onDoubleClick={() => openLabelEditor(l)}
          onClick={() => openLabelEditor(l)}
        >
          {l.text}
        </text>
      </g>
    );
  };

  const editorScreenPosition = (() => {
    if (!labelEditor) return null;
    const cx = view.tx + view.scale * (imgPos.x + labelEditor.x);
    const cy = view.ty + view.scale * (imgPos.y + labelEditor.y);
    return { left: cx, top: cy - 20 }; // shift up a bit from baseline
  })();

  return (
    <div className="w-full h-screen flex bg-zinc-50 text-zinc-900">
      {/* Sidebar */}
      <aside className="w-80 border-l border-zinc-200 bg-white p-4 flex flex-col gap-4 order-2">
        {sidebarPage === 'home' ? (
          <>
            <h2 className="text-lg font-semibold">Tools</h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                className={`px-3 py-2 rounded-xl border ${tool === 'arrow' ? 'bg-zinc-900 text-white' : 'bg-white'}`}
                onClick={() => { setTool('arrow'); setSidebarPage('tool'); }}
                title="Draw Arrow"
              >
                Arrow
              </button>
              <button
                className={`px-3 py-2 rounded-xl border ${tool === 'arrowText' ? 'bg-zinc-900 text-white' : 'bg-white'}`}
                onClick={() => { setTool('arrowText'); setSidebarPage('tool'); }}
                title="Arrow with Text"
              >
                Arrow + Text
              </button>
              <button
                className={`px-3 py-2 rounded-xl border ${tool === 'image' ? 'bg-zinc-900 text-white' : 'bg-white'}`}
                onClick={() => { setTool('image'); setSidebarPage('tool'); }}
                title="Manage Images"
              >
                Image
              </button>
              <button
                className={`px-3 py-2 rounded-xl border ${tool === 'rect' ? 'bg-zinc-900 text-white' : 'bg-white'}`}
                onClick={() => { setTool('rect'); setSidebarPage('tool'); }}
                title="Draw Rectangle"
              >
                Rectangle
              </button>
              <button
                className={`px-3 py-2 rounded-xl border ${tool === 'rectOutline' ? 'bg-zinc-900 text-white' : 'bg-white'}`}
                onClick={() => { setTool('rectOutline'); setSidebarPage('tool'); }}
                title="Draw Rectangle Outline"
              >
                Rect Outline
              </button>
            </div>

            <div className="pt-2 border-t" />
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Add Image</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="w-full text-sm"
              />
            </div>

            <div className="pt-2 border-t" />
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Save As</label>
              <input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="px-3 py-2 border rounded-xl text-sm"
                placeholder="iGeeksBlog Image"
              />
              <button
                onClick={handleSave}
                className="px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
              >
                Save JPEG
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <button
                className="text-sm underline"
                onClick={() => { setSidebarPage('home'); setTool(null); }}
                title="Back to tools"
              >
                ← Back
              </button>
              <div className="text-sm text-zinc-500">{
                tool === 'arrow' ? 'Arrow' :
                tool === 'arrowText' ? 'Arrow + Text' :
                tool === 'image' ? 'Images' :
                tool === 'rect' ? 'Rectangle' :
                'Rectangle Outline'
              } options</div>
            </div>

            {tool === 'image' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-sm font-medium">Add Image</label>
                  <input type="file" accept="image/*" onChange={(e) => handleFile(e.target.files?.[0])} />
                </div>
                <div className="flex flex-col gap-2 border-t pt-2">
                  <div className="text-sm font-medium">Fit</div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="fitMode" checked={fitMode==='original'} onChange={() => setFitMode('original')} />
                    Fit to original size
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="fitMode" checked={fitMode==='custom'} onChange={() => setFitMode('custom')} />
                    Fit to custom height
                    {fitMode==='custom' && (
                      <>
                        <input type="number" className="w-20 px-2 py-1 border rounded" value={customHeight}
                          onChange={(e)=> setCustomHeight(Math.max(1, parseInt(e.target.value||'0',10)))} />
                        <span className="text-xs text-zinc-500">px</span>
                      </>
                    )}
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="fitMode" checked={fitMode==='specific'} onChange={() => setFitMode('specific')} />
                    Fit to specific image
                    {fitMode==='specific' && (
                      <select className="ml-2 px-2 py-1 border rounded text-sm" value={fitRefId}
                        onChange={(e)=> setFitRefId(e.target.value)}>
                        {imgSrc && <option value="primary">1. First image</option>}
                        {otherImages.map((im, idx)=> (
                          <option key={im.id} value={im.id}>{imgSrc ? idx+2 : idx+1}. Image</option>
                        ))}
                      </select>
                    )}
                  </label>
                </div>
                <div className="text-sm text-zinc-500">Rearrange order (left to right)</div>
                <div className="flex flex-col gap-2">
                  {imgSrc && (
                    <div className="flex items-center justify-between p-2 border rounded-lg">
                      <div className="text-sm">1. Image</div>
                      <div className="text-xs text-zinc-500">{Math.round(imgW)}×{Math.round(imgH)}</div>
                    </div>
                  )}
                  {otherImages.map((im, idx) => (
                    <div key={im.id} className="flex items-center justify-between p-2 border rounded-lg">
                      <div className="text-sm">{imgSrc ? idx + 2 : idx + 1}. Image</div>
                      <div className="flex items-center gap-2">
                        <button
                          className="px-2 py-1 border rounded disabled:opacity-40"
                          onClick={() => {
                            setOtherImages((prev) => {
                              if (idx <= 0) return prev;
                              const arr = [...prev];
                              const t = arr[idx - 1];
                              arr[idx - 1] = arr[idx];
                              arr[idx] = t;
                              return arr;
                            });
                            setTimeout(() => {
                              reflowPositions(imgW);
                              fitToCanvas();
                            }, 0);
                          }}
                          disabled={idx === 0}
                        >↑</button>
                        <button
                          className="px-2 py-1 border rounded disabled:opacity-40"
                          onClick={() => {
                            setOtherImages((prev) => {
                              if (idx >= prev.length - 1) return prev;
                              const arr = [...prev];
                              const t = arr[idx + 1];
                              arr[idx + 1] = arr[idx];
                              arr[idx] = t;
                              return arr;
                            });
                            setTimeout(() => {
                              reflowPositions(imgW);
                              fitToCanvas();
                            }, 0);
                          }}
                          disabled={idx === otherImages.length - 1}
                        >↓</button>
                        <div className="text-xs text-zinc-500">{Math.round(im.w)}×{Math.round(im.h)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center gap-3">
              <label className="text-sm">Color</label>
              <input
                type="color"
                value={strokeColor}
                onChange={(e) => setStrokeColor(e.target.value)}
                className="h-9 w-12 p-1 border rounded-lg"
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="text-sm">Thickness</label>
              <input
                type="range"
                min={1}
                max={100}
                value={strokeWidth}
                onChange={(e) => setWidthAndSync(parseInt(e.target.value, 10))}
                className="flex-1"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={strokeWidthInput}
                onChange={(e) => {
                  setStrokeWidthInput(e.target.value);
                  const n = parseInt(e.target.value, 10);
                  if (!isNaN(n)) setStrokeWidth(clampWidth(n));
                }}
                onBlur={() => setWidthAndSync(strokeWidth)}
                className="w-16 px-2 py-1 border rounded-lg text-sm"
              />
            </div>

            {tool === 'arrowText' && (
              <div className="flex items-center gap-3">
                <label className="text-sm">Next number</label>
                <input
                  type="number"
                  min={-9999}
                  max={999999}
                  value={labelCounter}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    if (!isNaN(n)) setLabelCounter(n);
                  }}
                  className="w-24 px-2 py-1 border rounded-lg text-sm"
                />
              </div>
            )}

            {tool === 'arrowText' && (
              <div className="flex items-center gap-3">
                <label className="text-sm">Label size</label>
                <input
                  type="range"
                  min={50}
                  max={300}
                  value={parseInt(labelScaleInput, 10)}
                  onChange={(e) => {
                    const p = Math.max(50, Math.min(300, parseInt(e.target.value, 10) || 100));
                    setLabelScaleInput(String(p));
                    setLabelScale(p / 100);
                  }}
                  className="flex-1"
                />
                <input
                  type="number"
                  min={50}
                  max={300}
                  value={labelScaleInput}
                  onChange={(e) => {
                    setLabelScaleInput(e.target.value);
                    const p = parseInt(e.target.value, 10);
                    if (!isNaN(p)) setLabelScale(Math.max(50, Math.min(300, p)) / 100);
                  }}
                  onBlur={() => {
                    const p = Math.max(50, Math.min(300, parseInt(labelScaleInput, 10) || 100));
                    setLabelScaleInput(String(p));
                    setLabelScale(p / 100);
                  }}
                  className="w-16 px-2 py-1 border rounded-lg text-sm"
                />
                <span className="text-sm text-zinc-500">%</span>
              </div>
            )}
          </>
        )}
      </aside>

      {/* Main Stage */}
      <main className="flex-1 overflow-hidden p-4" ref={containerRef}>
        <div
          ref={stageRef}
          className="w-full h-full min-h-[70vh] rounded-2xl bg-white shadow-sm border border-zinc-200 relative"
          onDragOver={(e) => { e.preventDefault(); setIsDropping(true); }}
          onDragEnter={(e) => { e.preventDefault(); setIsDropping(true); }}
          onDragLeave={() => setIsDropping(false)}
          onDrop={(e) => { e.preventDefault(); setIsDropping(false); handleFile(e.dataTransfer.files[0]); }}
        >
          {isDropping && (
            <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-emerald-500 bg-emerald-50/60 text-emerald-700">
              <div className="text-sm font-medium">Drop image to load</div>
            </div>
          )}

          {!hasAnyImage && (
            <div className="absolute inset-0 flex items-center justify-center text-zinc-500">
              <p>Drop an image here or use the picker</p>
            </div>
          )}

          <div className="absolute top-3 left-3 z-10 flex items-center gap-2 bg-white/90 backdrop-blur px-2 py-1 rounded-xl border">
            <button onClick={zoomOut}>−</button>
            <div>{percent}%</div>
            <button onClick={zoomIn}>+</button>
            <button onClick={fitToCanvas}>100%</button>
          </div>

          <svg
            className="w-full h-full rounded-2xl"
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onWheel={onWheel}
          >
            <defs>
              <pattern id="checker" width="16" height="16" patternUnits="userSpaceOnUse">
                <rect width="16" height="16" fill="#f6f6f6" />
                <rect width="8" height="8" fill="#e9e9e9" />
                <rect x="8" y="8" width="8" height="8" fill="#e9e9e9" />
              </pattern>
            </defs>
            <rect x="0" y="0" width="100%" height="100%" fill="url(#checker)" />

            <g transform={`translate(${view.tx},${view.ty}) scale(${view.scale})`}>
              {imgSrc && <image href={imgSrc} x={imgPos.x} y={imgPos.y} width={imgW} height={imgH} />}
              {otherImages.map((im) => (
                <image key={im.id} href={im.src} x={im.x} y={im.y} width={im.w} height={im.h} />
              ))}
              {imgSrc && <rect x={imgPos.x} y={imgPos.y} width={imgW} height={imgH} fill="none" stroke="#7a7a7a" strokeWidth={4} />}
              {otherImages.map((im) => (
                <rect key={im.id + '-b'} x={im.x} y={im.y} width={im.w} height={im.h} fill="none" stroke="#7a7a7a" strokeWidth={4} />
              ))}

              {rects.map(renderRect)}
              {tempRect && renderRect({
                id: 'temp',
                ...(() => {
                  const start = tempRect.start; const end = tempRect.end;
                  const x = Math.min(start.x, end.x);
                  const y = Math.min(start.y, end.y);
                  const w = Math.abs(end.x - start.x);
                  const h = Math.abs(end.y - start.y);
                  return { x, y, w, h };
                })(),
                color: tempRect.color,
                thickness: tempRect.thickness,
                fill: tempRect.fill,
              })}

              {arrows.map(renderArrow)}
              {tempArrow && renderArrow(tempArrow)}

              {/* Labels */}
              {labels.map(renderLabel)}
            </g>
          </svg>
          {labelEditor && editorScreenPosition && (
            <div
              className="absolute z-20"
              style={{ left: editorScreenPosition.left, top: editorScreenPosition.top }}
            >
              <input
                ref={labelInputRef}
                className="px-2 py-1 border rounded bg-white shadow text-sm"
                value={labelEditor.text}
                onChange={(e) => setLabelEditor({ ...labelEditor, text: e.target.value })}
                onBlur={commitLabelEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitLabelEdit();
                  if (e.key === 'Escape') setLabelEditor(null);
                }}
                style={{ width: Math.max(32, (labelEditor.text?.length || 1) * 10) }}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
