"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const GROUPS = [
  { id: "tree", title: "트리 이미지", description: "관리자가 등록한 트리 중 하나를 선택해요." },
  { id: "topper", title: "트리 장식 레이어", description: "투명 PNG의 원래 위치와 크기 그대로 트리 위에 겹쳐요." },
  { id: "background", title: "배경 이미지", description: "트리 뒤에 깔릴 배경을 선택해요." },
  { id: "ornament", title: "오너먼트", description: "이미지를 누르면 트리에 장식이 추가돼요." },
  { id: "effect", title: "반짝임 이미지", description: "트리에 고정해서 적용하는 반짝임이에요." },
];

async function createPngBlob(svgElement, backgroundUrl) {
  const imageNodes = Array.from(svgElement.querySelectorAll("image"));
  const bitmapCache = new Map();
  const canvas = document.createElement("canvas");
  canvas.width = 1800;
  canvas.height = 2000;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이미지 캔버스를 만들 수 없어요.");

  const loadBitmap = async (href) => {
    if (!bitmapCache.has(href)) {
      bitmapCache.set(href, (async () => {
        const response = await fetch(new URL(href, window.location.origin).href, {
          cache: "force-cache",
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("트리 또는 장식 이미지를 불러오지 못했어요. 이미지 주소와 저장소 연결을 확인해 주세요.");
        const blob = await response.blob();
        if (typeof createImageBitmap === "function") return createImageBitmap(blob);
        const objectUrl = URL.createObjectURL(blob);
        try {
          const image = new Image();
          image.src = objectUrl;
          await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error("이미지를 불러오지 못했어요."));
          });
          return image;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      })());
    }
    return bitmapCache.get(href);
  };

  const drawImageFit = (bitmap, x, y, width, height, mode) => {
    const sourceRatio = bitmap.width / bitmap.height;
    const targetRatio = width / height;
    let drawWidth = width;
    let drawHeight = height;
    if ((mode === "slice" && sourceRatio > targetRatio) || (mode !== "slice" && sourceRatio < targetRatio)) {
      drawWidth = height * sourceRatio;
    } else {
      drawHeight = width / sourceRatio;
    }
    const drawX = x + (width - drawWidth) / 2;
    const drawY = y + (height - drawHeight) / 2;
    context.drawImage(bitmap, drawX * 2, drawY * 2, drawWidth * 2, drawHeight * 2);
  };

  // 기본 바탕을 먼저 그리고, 선택한 배경 사진은 SVG 추출과 별도로 직접 읽어 그려요.
  context.fillStyle = "#f5f0e7";
  context.fillRect(0, 0, canvas.width, canvas.height);

  try {
    if (backgroundUrl) {
      const backgroundImage = new window.Image();
      backgroundImage.src = new URL(backgroundUrl, window.location.href).href;
      if (typeof backgroundImage.decode === "function") {
        await backgroundImage.decode();
      } else {
        await new Promise((resolve, reject) => {
          backgroundImage.onload = resolve;
          backgroundImage.onerror = () => reject(new Error("배경 사진을 PNG에 넣지 못했어요. 배경 이미지를 다시 선택해 주세요."));
        });
      }
      const scale = Math.max(canvas.width / backgroundImage.naturalWidth, canvas.height / backgroundImage.naturalHeight);
      const drawWidth = backgroundImage.naturalWidth * scale;
      const drawHeight = backgroundImage.naturalHeight * scale;
      context.drawImage(backgroundImage, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
    }

    // 배경은 위에서 직접 그렸으므로 나머지 SVG 이미지 레이어만 기존 순서대로 합성해요.
    const loaded = await Promise.all(imageNodes.filter((node) => {
      const href = node.getAttribute("href") || node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      return !backgroundUrl || href !== backgroundUrl;
    }).map(async (node) => {
      const href = node.getAttribute("href") || node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href) return null;
      const bitmap = await loadBitmap(href);
      const x = Number(node.getAttribute("x") || 0);
      const y = Number(node.getAttribute("y") || 0);
      const width = Number(node.getAttribute("width") || 0);
      const height = Number(node.getAttribute("height") || 0);
      let offsetX = 0;
      let offsetY = 0;
      const transform = node.parentElement?.getAttribute("transform") || "";
      const translate = transform.match(/translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*\)/);
      if (translate) {
        offsetX = Number(translate[1]);
        offsetY = Number(translate[2]);
      }
      return {
        bitmap,
        x: x + offsetX,
        y: y + offsetY,
        width,
        height,
        mode: (node.getAttribute("preserveAspectRatio") || "").includes("slice") ? "slice" : "meet",
      };
    }));

    loaded.forEach((item) => {
      if (item) drawImageFit(item.bitmap, item.x, item.y, item.width, item.height, item.mode);
    });

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG 변환에 실패했어요."));
      }, "image/png");
    });
  } finally {
    bitmapCache.forEach((promise) => {
      promise.then((bitmap) => {
        if (typeof bitmap.close === "function") bitmap.close();
      }).catch(() => {});
    });
  }
}

function TreeCanvas({ svgRef, background, tree, topper, effects, ornaments, selectedId, onImageError, onPointerDown, onPointerMove, onPointerUp }) {
  const [imageSizes, setImageSizes] = useState({});
  useEffect(() => {
    let active = true;
    const layers = [tree, topper, ...effects].filter(Boolean);
    layers.forEach((item) => {
      if (imageSizes[item.id]) return;
      const image = new window.Image();
      image.onload = () => {
        if (!active) return;
        setImageSizes((current) => current[item.id]
          ? current
          : { ...current, [item.id]: { width: image.naturalWidth, height: image.naturalHeight } });
      };
      image.onerror = () => onImageError(item);
      image.src = item.url;
    });
    return () => { active = false; };
  }, [tree, topper, effects, imageSizes, onImageError]);

  const layerBounds = (item, alignWithTree = false) => {
    const size = imageSizes[item.id];
    if (!size?.width || !size?.height) return { x: 75, y: 80, width: 750, height: 855 };

    // 트리와 같은 기준점에 레이어를 겹쳐요.
    // 투명 여백이 포함된 전체 캔버스형 장식도 화면 중앙에 따로 정렬하지 않아야
    // 트리 꼭대기에서 별이 떨어져 보이거나 장식 위치가 어긋나지 않아요.
    const treeSize = tree ? imageSizes[tree.id] : null;
    const treeOffsetX = treeSize?.width ? (900 - treeSize.width) / 2 : 0;
    const treeOffsetY = treeSize?.height ? (1000 - treeSize.height) / 2 : 0;

    return {
      x: alignWithTree ? treeOffsetX : (900 - size.width) / 2,
      y: alignWithTree ? treeOffsetY : (1000 - size.height) / 2,
      width: size.width,
      height: size.height,
    };
  };

  return (
    <svg
      ref={svgRef}
      className="tree-scene"
      viewBox="0 0 900 1000"
      style={{ touchAction: "none", userSelect: "none" }}
      xmlns="http://www.w3.org/2000/svg"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <rect width="900" height="1000" fill="#f5f0e7" />
      {background ? (
        <image href={background.url} x="0" y="0" width="900" height="1000" preserveAspectRatio="xMidYMid slice" onError={() => onImageError(background)} />
      ) : (
        <g>
          <rect width="900" height="1000" fill="#f2eee5" />
          <path d="M0 880 Q220 840 450 880 T900 870 V1000 H0Z" fill="#e6ded0" opacity=".55" />
        </g>
      )}
      {tree ? (
        <image href={tree.url} {...layerBounds(tree)} preserveAspectRatio="none" onError={() => onImageError(tree)} />
      ) : null}
      {effects.map((item) => (
        <image key={item.id} href={item.url} {...layerBounds(item, true)} preserveAspectRatio="none" pointerEvents="none" onError={() => onImageError(item)} />
      ))}
      {tree && topper ? (
        <image href={topper.url} {...layerBounds(topper, true)} preserveAspectRatio="none" pointerEvents="none" onError={() => onImageError(topper)} />
      ) : null}
      {ornaments.map((item) => (
        <g
          key={item.id}
          transform={"translate(" + item.x + " " + item.y + ")"}
          onPointerDown={(event) => onPointerDown(event, item.id)}
          style={{ cursor: "grab", touchAction: "none" }}
        >
          <image
            href={item.url}
            x={-item.width / 2}
            y={-item.height / 2}
            width={item.width}
            height={item.height}
            preserveAspectRatio="none"
            onError={() => onImageError(item)}
          />
          {selectedId === item.id ? (
            <circle className="selection-outline" r={item.size * 0.68} fill="none" stroke="#a96c57" strokeWidth="4" strokeDasharray="9 7" />
          ) : null}
        </g>
      ))}
    </svg>
  );
}

function AssetChoice({ item, active, onClick, compact = false }) {
  const [failed, setFailed] = useState(false);
  return (
    <button type="button" className={"asset-choice " + (active ? "active" : "") + (compact ? " compact" : "")} onClick={onClick}>
      <span className="asset-choice-thumb">
        {failed ? <span className="asset-image-failed">이미지<br/>불러오기 실패</span> : <img src={item.url} alt="" onError={() => setFailed(true)} />}
      </span>
      <span className="asset-choice-name">{item.name || "이름 없는 PNG"}</span>
      {active ? <span className="asset-choice-check">✓</span> : null}
    </button>
  );
}

export default function Home() {
  const [assets, setAssets] = useState([]);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [assetError, setAssetError] = useState("");
  const [imageErrorDetails, setImageErrorDetails] = useState([]);
  const [treeId, setTreeId] = useState("");
  const [topperId, setTopperId] = useState("");
  const [backgroundId, setBackgroundId] = useState("");
  const [ornaments, setOrnaments] = useState([]);
  const [treeEffectAssignments, setTreeEffectAssignments] = useState({});
  const [disabledSparkleIds, setDisabledSparkleIds] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const serialRef = useRef(0);

  const trees = useMemo(() => assets.filter((item) => item.category === "tree"), [assets]);
  const toppers = useMemo(() => assets.filter((item) => item.category === "topper"), [assets]);
  const backgrounds = useMemo(() => assets.filter((item) => item.category === "background"), [assets]);
  const ornamentAssets = useMemo(() => assets.filter((item) => item.category === "ornament"), [assets]);
  const effectAssets = useMemo(() => assets.filter((item) => item.category === "effect"), [assets]);

  const selectedTree = trees.find((item) => item.id === treeId) || trees[0] || null;
  const selectedTopper = topperId === "__none__" ? null : (toppers.find((item) => item.id === topperId) || toppers[0] || null);
  const selectedBackground = backgrounds.find((item) => item.id === backgroundId) || backgrounds[0] || null;
  const assignedEffectIds = selectedTree ? (treeEffectAssignments[selectedTree.id] || []) : [];
  const appliedEffects = effectAssets.filter((item) => assignedEffectIds.includes(item.id));
  const visibleEffects = appliedEffects.filter((item) => !disabledSparkleIds.includes(item.id));

  const toggleSparkle = (id) => {
    setDisabledSparkleIds((current) => current.includes(id)
      ? current.filter((itemId) => itemId !== id)
      : current.concat(id));
  };

  const refreshAssets = async () => {
    setLoadingAssets(true);
    try {
      const response = await fetch("/api/assets", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "이미지 목록을 불러오지 못했어요.");
      setAssets(data.assets || []);
      setTreeEffectAssignments(data.treeEffectAssignments || {});
      setImageErrorDetails([]);
      setAssetError("");
    } catch (error) {
      setAssetError(error.message || "이미지 목록을 불러오지 못했어요.");
    } finally {
      setLoadingAssets(false);
    }
  };

  useEffect(() => {
    refreshAssets();
  }, []);

  const handleAssetImageError = (item) => {
    setImageErrorDetails((current) => current.some((entry) => entry.id === item.id)
      ? current
      : current.concat({ id: item.id, name: item.name, url: item.url, isPublicUrl: item.isPublicUrl }));
  };

  const addOrnament = (asset) => {
    const index = ornaments.length;
    const angle = index * 2.399963;
    const radius = 75 + (index % 4) * 30;
    const id = "ornament-" + Date.now() + "-" + serialRef.current++;
    const image = new window.Image();
    image.onload = () => {
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!width || !height) return;
      setOrnaments((current) => current.concat({
        id,
        assetId: asset.id,
        url: asset.url,
        name: asset.name,
        x: Math.max(width / 2, Math.min(900 - width / 2, 450 + Math.cos(angle) * radius)),
        y: 275 + (index % 7) * 83 + Math.sin(angle) * 25,
        width,
        height,
      }));
      setSelectedId(id);
    };
    image.onerror = () => {
      handleAssetImageError(asset);
      setMessage("오너먼트 원본 크기를 읽지 못했어요. 이미지를 다시 확인해 주세요.");
    };
    image.src = asset.url;
  };

  const getPoint = (event, rect = svgRef.current.getBoundingClientRect()) => ({
    x: ((event.clientX - rect.left) / rect.width) * 900,
    y: ((event.clientY - rect.top) / rect.height) * 1000,
  });

  const onPointerDown = (event, id) => {
    event.preventDefault();
    event.stopPropagation();
    const item = ornaments.find((ornament) => ornament.id === id);
    if (!item) return;
    const rect = svgRef.current.getBoundingClientRect();
    const point = getPoint(event, rect);
    dragRef.current = {
      id,
      dx: point.x - item.x,
      dy: point.y - item.y,
      x: item.x,
      y: item.y,
      element: event.currentTarget,
      pointerId: event.pointerId,
    };
    setSelectedId(id);
    // 실제 오너먼트 요소가 포인터를 캡처해야 손가락이 SVG 경계를 벗어나도 드래그가 끊기지 않아요.
    if (event.currentTarget?.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    // 모바일 브라우저가 합쳐 전달한 포인터 이동 이벤트 중 가장 최신 좌표를 사용해요.
    const events = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
    const latestEvent = events.length ? events[events.length - 1] : event;
    const point = getPoint(latestEvent);
    const x = Math.max(45, Math.min(855, point.x - drag.dx));
    const y = Math.max(45, Math.min(955, point.y - drag.dy));
    drag.x = x;
    drag.y = y;
    // 드래그 중 React 전체 렌더링을 피하고 SVG 요소만 즉시 이동해요.
    if (drag.element) drag.element.setAttribute("transform", "translate(" + x + " " + y + ")");
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    // 최종 위치만 상태에 반영해 다음 렌더링에도 위치를 유지해요.
    setOrnaments((current) => current.map((item) => item.id === drag.id
      ? { ...item, x: drag.x, y: drag.y }
      : item));
  };

  const removeSelected = () => {
    if (!selectedId) return;
    setOrnaments((current) => current.filter((item) => item.id !== selectedId));
    setSelectedId("");
  };

  const clearOrnaments = () => {
    setOrnaments([]);
    setSelectedId("");
    setMessage("트리 위 오너먼트를 모두 비웠어요.");
  };

  const downloadPng = async () => {
    if (!selectedTree) {
      setMessage("먼저 관리자 페이지에서 트리 PNG를 등록해 주세요.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setMessage("고화질 PNG를 만들고 있어요.");
    try {
      const blob = await createPngBlob(svgRef.current, selectedBackground?.url);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "merry-tree-studio.png";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setMessage("완성한 트리를 PNG로 저장했어요!");
    } catch (error) {
      setMessage(error.message || "PNG 저장에 실패했어요.");
    } finally {
      setBusy(false);
    }
  };

  const sharePng = async () => {
    if (!selectedTree) {
      setMessage("먼저 관리자 페이지에서 트리 PNG를 등록해 주세요.");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const blob = await createPngBlob(svgRef.current, selectedBackground?.url);
      const file = new File([blob], "merry-tree-studio.png", { type: "image/png" });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "MERRY TREE-MAS", text: "내가 꾸민 크리스마스 트리!" });
        setMessage("완성한 트리를 공유했어요.");
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "merry-tree-studio.png";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        setMessage("이 브라우저는 파일 공유를 지원하지 않아 PNG로 저장했어요.");
      }
    } catch (error) {
      if (error.name !== "AbortError") setMessage(error.message || "이미지 공유에 실패했어요.");
    } finally {
      setBusy(false);
    }
  };


  return (
    <main className="app-shell">
      <header className="site-header">
        <a className="brand-mark" href="/">MERRY TREE-MAS</a>
        <a className="admin-shortcut" href="/admin">ADMINISTRATOR ↗</a>
      </header>

      <section className="intro">
        <div className="intro-kicker">✦ &nbsp; THE HODO THEATER &nbsp; ✦</div>
        <h1 className="intro-wordmark-heading"><img className="intro-wordmark" src="/merry-tree-mas.png" alt="MERRY TREE-MAS" /></h1>
        <p>오너먼트를 달고 나만의 크리스마스 트리를 완성해 보세요.</p>
      </section>

      <div className="workspace">
        <section className="preview-column">
          <div className="preview-heading">
            <div><span className="section-eyebrow">MY CHRISTMAS CANVAS</span><h2>나만의 크리스마스 트리</h2></div>
            <span className="live-pill"><i /> LIVE PREVIEW</span>
          </div>
          <div className="canvas-card">
            <div className="canvas-topline"><span>✦ &nbsp; MERRY TREE-MAS</span><span>DRAG TO DECORATE</span></div>
            <div className="scene-frame">
              <TreeCanvas
                svgRef={svgRef}
                background={selectedBackground}
                tree={selectedTree}
                topper={selectedTopper}
                effects={visibleEffects}
                ornaments={ornaments}
                selectedId={selectedId}
                onImageError={handleAssetImageError}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
              />
              <button className="scene-delete-button" type="button" onClick={removeSelected} disabled={!selectedId}>선택 삭제 −</button>
              {!selectedTree ? (
                <div className="scene-empty">
                  <span>✦</span>
                  <strong>트리 이미지가 아직 없어요</strong>
                  <small>관리자 페이지에서 사용할 트리 PNG를 등록해 주세요.</small>
                  <a href="/admin">관리자 페이지 열기 ↗</a>
                </div>
              ) : null}
            </div>
            <div className="canvas-footer"><span>✦ &nbsp; MADE WITH YOUR OWN CHRISTMAS TREE</span><span>{ornaments.length} ORNAMENT{ornaments.length === 1 ? "" : "S"}</span></div>
          </div>
          <div className="preview-tip"><span>✧</span> 오너먼트를 드래그해 원하는 위치에 놓아 보세요.</div>
        </section>

        <aside className="control-panel">
          <div className="panel-header"><div><span className="section-eyebrow">LET'S DECORATE</span><h2>꾸미기 도구</h2></div><button className="reset-button" type="button" onClick={clearOrnaments}>장식 비우기 ↺</button></div>

          {assetError ? <div className="notice warning">{assetError}<a href="/admin">관리자 설정 확인 ↗</a></div> : null}
          {imageErrorDetails.length ? (
            <div className="notice warning">
              {imageErrorDetails.length}개 이미지가 브라우저에서 열리지 않아요. 원본 이미지 링크를 열어 403 또는 404 오류인지 확인해 주세요.
              {imageErrorDetails.map((item) => <a key={item.id} href={item.url} target="_blank" rel="noreferrer">{item.name || "PNG 이미지"} 원본 열기 ↗</a>)}
            </div>
          ) : null}

          <section className="tool-section">
            <div className="tool-title-row"><h3><span className="tool-number">01</span> 트리 선택</h3><span className="tool-caption">TREE PNG</span></div>
            {loadingAssets ? <p className="empty-copy">트리 이미지를 불러오는 중이에요.</p> : trees.length ? (
              <div className="asset-picker-grid tree-picker">
                {trees.map((item) => <AssetChoice key={item.id} item={item} active={selectedTree?.id === item.id} onClick={() => setTreeId(item.id)} />)}
              </div>
            ) : <p className="empty-copy">관리자 페이지에서 트리 PNG를 등록하면 여기에 선택지가 생겨요.</p>}
          </section>

          <section className="tool-section">
            <div className="tool-title-row"><h3><span className="tool-number">02</span> 트리 꼭대기 장식</h3><span className="tool-caption">TOPPER PNG</span></div>
            <p className="tool-description">투명 PNG의 원래 위치 그대로 트리 위에 레이어처럼 겹쳐요.</p>
            {toppers.length ? (
              <>
                <div className="topper-picker-grid">
                  <button type="button" className={"topper-choice topper-none " + (!selectedTopper ? "active" : "")} onClick={() => setTopperId("__none__")}>
                    <span className="topper-none-icon">×</span><small>사용 안 함</small>
                  </button>
                  {toppers.map((item) => (
                    <AssetChoice key={item.id} item={item} active={selectedTopper?.id === item.id} onClick={() => setTopperId(item.id)} />
                  ))}
                </div>
              </>
            ) : <p className="empty-copy">관리자 페이지에서 트리 꼭대기 장식 PNG를 등록하면 여기에 선택지가 생겨요.</p>}
          </section>

          <section className="tool-section">
            <div className="tool-title-row"><h3><span className="tool-number">03</span> 배경 선택</h3><span className="tool-caption">BACKGROUND PNG</span></div>
            {backgrounds.length ? (
              <div className="asset-picker-grid">
                {backgrounds.map((item) => <AssetChoice key={item.id} item={item} active={selectedBackground?.id === item.id} onClick={() => setBackgroundId(item.id)} />)}
              </div>
            ) : <p className="empty-copy">등록된 배경이 없어요. 배경 없이도 트리를 꾸밀 수 있어요.</p>}
          </section>

          <section className="tool-section">
            <div className="tool-title-row"><h3><span className="tool-number">04</span> 오너먼트</h3><span className="tool-caption">ORNAMENT PNG</span></div>
            <p className="tool-description">오너먼트를 누르면 트리에 하나씩 추가돼요.</p>
            {ornamentAssets.length ? (
              <div className="ornament-picker-grid">
                {ornamentAssets.map((item) => (
                  <button key={item.id} type="button" className="ornament-choice" onClick={() => addOrnament(item)} title={item.name + " 추가"}>
                    <span><img src={item.url} alt="" onError={() => handleAssetImageError(item)} /></span><small>{item.name}</small>
                  </button>
                ))}
              </div>
            ) : <p className="empty-copy">관리자 페이지에서 오너먼트 PNG를 등록해 주세요.</p>}
            <div className="selected-tools"><span>{selectedId ? "오너먼트가 선택되었어요." : "트리 위 장식을 선택해 보세요."}</span></div>
          </section>

          <section className="tool-section effect-section">
            <div className="tool-title-row"><h3><span className="tool-number">05</span> 반짝임 더하기</h3><span className="tool-caption">SPARKLE PNG</span></div>
            <p className="tool-description">반짝임을 하나씩 눌러 개별적으로 켜거나 끌 수 있어요.</p>
            {appliedEffects.length ? (
              <div className="effect-picker-list">
                {appliedEffects.map((item) => {
                  const enabled = !disabledSparkleIds.includes(item.id);
                  return (
                    <button key={item.id} type="button" className={"effect-choice " + (enabled ? "active" : "")} onClick={() => toggleSparkle(item.id)} aria-pressed={enabled}>
                      <span className="effect-choice-thumb"><img src={item.url} alt="" onError={() => handleAssetImageError(item)} /></span>
                      <span className="effect-choice-name">{item.name}</span>
                      <span className="effect-choice-check">{enabled ? "✓ 켜짐" : "꺼짐"}</span>
                    </button>
                  );
                })}
              </div>
            ) : <p className="empty-copy">{selectedTree ? "이 트리에 연결된 반짝임이 아직 없어요." : "트리를 선택하면 연결된 반짝임이 적용돼요."} 관리자 페이지에서 트리별로 지정할 수 있어요.</p>}
          </section>

          <div className="export-section">
            <div className="export-copy"><span>OWN YOUR TREE</span><strong>완성한 트리를 간직해 보세요.</strong></div>
            <button className="download-button" type="button" onClick={downloadPng} disabled={busy}>↓ &nbsp; PNG 이미지 저장</button>
            <button className="share-button" type="button" onClick={sharePng} disabled={busy}>↗ &nbsp; 이미지 공유하기</button>
          </div>
          <p className="privacy-note">자유롭게 꾸미고 저장할 수 있어요.</p>
          {message ? <div className="notice" role="status">{message}</div> : null}
        </aside>
      </div>
      <footer className="site-footer">✦ &nbsp; MERRY TREE-MAS &nbsp; · &nbsp; ⓒ胡桃劇場 &nbsp; ✦</footer>
    </main>
  );
}
