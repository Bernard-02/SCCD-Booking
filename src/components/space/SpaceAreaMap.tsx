/**
 * 空間地圖組件
 * 載入 A5F 平面圖 SVG 並支援區域縮放與區塊選擇。
 * 未開放（後台關閉）的格子：可檢視、可放大，但畫停用色、cursor not-allowed、不能點；整區都關閉時說明框顯示「此區域目前不開放租借」。
 * 已被借走的格子放大後同樣 not-allowed；縮小狀態整區（含已借走）都是 pointer——點了是放大該區。
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSpaceBlocks, useClosedSpaceIds } from '../../services/spaceService'
import { useT } from '../../stores/langStore'
import { useAreaName } from '../../services/contentService'
import { usePopExit } from '../../hooks/useDialogExit'
import { AREA_SUBCATEGORY as areaToSubCategory } from '../cart/cartHelpers'
import { useIsMobile } from '../../hooks/useIsMobile'

// --- CONSTANTS ---

// 平面圖 SVG 的內容留一份（2026-12-18 Bernard：再進空間頁不用重抓，第一個畫面就有地圖）
let svgCache: string | null = null
const MOBILE_BLOCK_SIZE = 44


// 區域對應 (大區塊)
const areaMapping: Record<string, { deposit: number; key: string; subCategoryId: string }> = {
  'Square': { deposit: 1000, key: 'square', subCategoryId: 'Square' },
  'Area_F': { deposit: 1000, key: 'square', subCategoryId: 'Square' }, // F1–F6 算中庭（SVG 仍是獨立群組）
  'Corridor': { deposit: 1000, key: 'corridor', subCategoryId: 'CasePermitArea' },
  'Front_Terrace': { deposit: 1000, key: 'front-terrace', subCategoryId: 'FrontTerrace' },
  'Back_Terrace': { deposit: 2000, key: 'back-terrace', subCategoryId: 'BackTerrace' },
  'Glass_Wall': { deposit: 1000, key: 'glass-wall', subCategoryId: 'GlassWall' },
  'Pillar': { deposit: 1000, key: 'pillar', subCategoryId: 'CasePermitArea' },
  'Glass_Wall_Y4-Y7': { deposit: 1000, key: 'corridor', subCategoryId: 'CasePermitArea' } // Y4–Y7 在 DB 屬 corridor
};

// 子分類對應
const subCategoryToAreaKey: Record<string, string> = {
  'Square': 'square',
  'FrontTerrace': 'front-terrace',
  'BackTerrace': 'back-terrace',
  'GlassWall': 'glass-wall',
  'CasePermitArea': 'case-permit'
};

// 縮放配置
const zoomConfigs: Record<string, { scale: number; translateX: number; translateY: number }> = {
  'square': { scale: 1.8, translateX: 7, translateY: 25 },
  'front-terrace': { scale: 2, translateX: -16, translateY: -30 },
  'back-terrace': { scale: 2.3, translateX: 25, translateY: 10 },
  'glass-wall': { scale: 1, translateX: 0, translateY: -2 },
  'case-permit': { scale: 1, translateX: 0, translateY: 0 }
};

// --- INTERFACES ---

interface TooltipInfo {
  visible: boolean;
  x: number;
  y: number;
  subCategoryId: string; // 區域名稱用它查（後台可改英文）
  deposit: number;
  closed: boolean; // 整區未開放
}

interface SpaceAreaMapProps {
  selectedSubCategory: string | null;
  onAreaClick?: (subCategoryId: string) => void;
  onBlockSelect?: (blockId: string) => void;
  selectedBlocks?: string[];
  rentedBlocks?: string[];
  cartBlocks?: string[]; // 已加入購物車的區塊
  partialBlocks?: string[]; // 部分時段可借（橘）：你選的區間裡有幾天被佔
  onPartialClick?: (blockId: string) => void; // 點橘格 → 開選段 popup（SpacePage）
}

// --- COMPONENT ---

const SpaceAreaMap: React.FC<SpaceAreaMapProps> = ({
  selectedSubCategory,
  onAreaClick,
  onBlockSelect,
  selectedBlocks = [],
  rentedBlocks = [],
  cartBlocks = [],
  partialBlocks = [],
  onPartialClick
}) => {
  const t = useT()
  const mobile = useIsMobile()
  const areaName = useAreaName()
  // 區塊定義（id → 區域）來自 Supabase space_blocks；佔用狀態由 rentedBlocks prop 傳入
  const blocksData = useSpaceBlocks();
  const closedIds = useClosedSpaceIds();

  const containerRef = useRef<HTMLDivElement>(null);
  const originalViewBox = useRef<string | null>(null)
  const [svgContent, setSvgContent] = useState<string | null>(svgCache);
  const [svgElement, setSvgElement] = useState<SVGSVGElement | null>(null);
  const tipExit = usePopExit() // 提示框消失時縮回去
  // 離開一區後等一下才收：0.1 秒內又進到某一區（跨過格子之間的縫）就只換內容，不收起再跳出來
  const hideTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])
  const [tooltip, setTooltip] = useState<TooltipInfo>({
    visible: false, x: 0, y: 0, subCategoryId: '', deposit: 0, closed: false
  });
  const eventListenersRef = useRef<Array<{ element: Element; type: string; handler: (e: Event) => void }>>([]);

  // 1. 先 fetch SVG 內容（這個分頁只抓一次，留在 svgCache）
  useEffect(() => {
    if (svgCache) return;
    let isMounted = true;

    fetch('/Area/A5F Area Booking.svg')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then(content => {
        svgCache = content;
        if (isMounted) setSvgContent(content);
      })
      .catch(err => console.error('[SpaceAreaMap] Failed to load SVG:', err));

    return () => { isMounted = false; };
  }, []);

  // 2. SVG 內容載入後，注入到 DOM。注入與下面的上色都用 layout effect（2026-12-18 Bernard）：
  // 原本是 effect，畫面會先畫出還沒上色的 SVG、隔幾幀才變成真的狀態；layout effect 在畫出來之前就做完
  useLayoutEffect(() => {
    if (!svgContent || !containerRef.current) return;

    containerRef.current.innerHTML = svgContent;
    const svg = containerRef.current.querySelector('svg');

    if (svg) {
      originalViewBox.current = svg.getAttribute('viewBox')
      svg.style.width = '100%';
      svg.style.height = 'auto';
      svg.style.maxHeight = '100%';
      svg.style.display = 'block';
      // 比框矮＝上下置中，比框高（手機選了區）＝從頂端排、在框裡捲。用 auto margin 不用 items-center：置中的東西比框高時上半截會捲不到
      svg.style.margin = 'auto 0';
      svg.id = 'area-booking-svg';
      svg.style.transition = 'transform 0.5s ease-in-out';
      svg.style.transformOrigin = 'center center';
      // 格子都是 rect／polygon，path 只有編號與外框線（編號有黃、白、灰、黑四種，黑的沒有 class，不能用 class 挑）：
      // 一律讓滑鼠事件穿透，點格子的任何地方（含編號）都算點到格子
      svg.querySelectorAll<SVGElement>('path').forEach(l => { l.style.pointerEvents = 'none'; });
      // 格線（#Map_Outline）也疊在格子上面：滑過格線原本算「離開這一區」，提示框收起又跳出來（2026-12-15 Bernard），一樣讓它穿透
      svg.querySelectorAll<SVGElement>('#Map_Outline').forEach(l => { l.style.pointerEvents = 'none'; });
      setSvgElement(svg);
    }
  }, [svgContent]);

  // 手機換區：地圖從原本的位置移動＋放大過去，不是直接跳到新的一區（2026-12-25 Bernard）。
  // 桌機本來就是 transform 的 transition；手機是改 viewBox 與高度（下面那個 effect），沒有東西可以 transition，所以用 FLIP：
  // 這裡先記下換之前地圖在畫面上的位置，版面換好後（再下面的 effect）從舊位置 transition 到新位置。系統設定減少動態時直接換
  const zoomFrom = useRef<DOMMatrix | null>(null)
  useLayoutEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    zoomFrom.current = mobile && !still ? svgElement?.getScreenCTM() ?? null : null
    if (containerRef.current) containerRef.current.scrollTop = 0 // 換區捲回最上面，不停在上一區捲到的位置
  }, [selectedSubCategory]) // eslint-disable-line react-hooks/exhaustive-deps

  // 手機選區時裁出該區的範圍，讓格子盡量接近 44px，並將地圖控制在畫面寬度內。
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!svgElement || !container || !originalViewBox.current) return
    svgElement.setAttribute('viewBox', originalViewBox.current)
    svgElement.style.height = 'auto'
    svgElement.style.maxHeight = '100%'
    svgElement.style.overflow = ''
    if (!mobile || !selectedSubCategory) return

    const groups = Object.entries(areaMapping).flatMap(([id, area]) => {
      if (area.subCategoryId !== selectedSubCategory) return []
      const group = svgElement.querySelector<SVGGraphicsElement>('#' + id)
      return group ? [group.getBBox()] : []
    })
    if (!groups.length) return

    const x1 = Math.min(...groups.map(box => box.x))
    const y1 = Math.min(...groups.map(box => box.y))
    const x2 = Math.max(...groups.map(box => box.x + box.width))
    const y2 = Math.max(...groups.map(box => box.y + box.height))
    if (x2 <= x1 || y2 <= y1) return

    const blockSizes = Object.entries(blocksData).flatMap(([id, block]) => {
      if (areaToSubCategory[block.area] !== selectedSubCategory) return []
      const node = svgElement.querySelector<SVGGraphicsElement>('#' + id)
      if (!node) return []
      const { width, height } = node.getBBox()
      return width > 0 && height > 0 ? [Math.min(width, height)] : []
    }).sort((a, b) => a - b)
    const typicalBlock = blockSizes[Math.floor(blockSizes.length / 2)] ?? (x2 - x1) / 6
    const gutter = typicalBlock * 0.25

    const fit = () => {
      const width = container.clientWidth
      if (!width) return
      const viewWidth = Math.max(x2 - x1 + gutter * 2, width * typicalBlock / MOBILE_BLOCK_SIZE)
      const viewHeight = y2 - y1 + gutter * 2
      svgElement.setAttribute('viewBox', [x1 - (viewWidth - (x2 - x1)) / 2, y1 - gutter, viewWidth, viewHeight].join(' '))
      svgElement.style.height = width * viewHeight / viewWidth + 'px'
      svgElement.style.maxHeight = 'none'
      // 裁掉的部分照樣畫出來（外面的框會切）：移動放大的過程看得到整張地圖，不是只有這一區憑空出現
      svgElement.style.overflow = 'visible'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    return () => observer.disconnect()
  }, [svgElement, mobile, selectedSubCategory, blocksData])

  // FLIP 的後半：新版面排好了，先套一個「看起來跟換之前一模一樣」的 transform，再 transition 回沒有 transform
  useLayoutEffect(() => {
    const from = zoomFrom.current
    zoomFrom.current = null
    if (!svgElement || !from) return
    svgElement.style.transition = 'none' // 上一次還沒跑完的先停掉，量的才是新版面本身的位置
    svgElement.style.transform = 'none'
    const to = svgElement.getScreenCTM()
    if (to) {
      const box = svgElement.getBoundingClientRect()
      const cx = box.left + box.width / 2, cy = box.top + box.height / 2 // transform-origin 在中心
      svgElement.style.transform = new DOMMatrix().translate(-cx, -cy).multiply(from).multiply(to.inverse()).translate(cx, cy).toString()
      svgElement.getBoundingClientRect() // 讓瀏覽器先吃到起點，下面改回 none 才會有 transition
    }
    svgElement.style.transition = 'transform 0.5s ease-in-out'
    svgElement.style.transform = 'none'
  }, [selectedSubCategory]) // eslint-disable-line react-hooks/exhaustive-deps

  // Effect for ALL SVG interactions (zooming, dimming, styling, event listeners)；layout effect 見上面 2.
  useLayoutEffect(() => {
    if (!svgElement) return;

    // --- 1. Cleanup & Helpers ---
    eventListenersRef.current.forEach(({ element, type, handler }) => {
      element.removeEventListener(type, handler);
    });
    eventListenersRef.current = [];

    const addEventListener = (element: Element, type: string, handler: (e: Event) => void) => {
      element.addEventListener(type, handler);
      eventListenersRef.current.push({ element, type, handler });
    };

    const blockElements = svgElement.querySelectorAll('g[id], path[id], rect[id], polygon[id], circle[id]');
    blockElements.forEach(el => {
      if (el.hasAttribute('data-map-keyboard')) {
        for (const attribute of ['data-map-keyboard', 'tabindex', 'role', 'aria-label', 'aria-pressed', 'aria-haspopup']) {
          el.removeAttribute(attribute)
        }
      }
      el.classList.remove('area-block', 'is-available', 'is-selected', 'is-rented', 'is-partial', 'is-interactive', 'is-disabled', 'is-closed');
      (el as HTMLElement).style.opacity = '1';
      (el as HTMLElement).style.cursor = ''; // 外層設的區域 pointer 不能帶進放大狀態
    });

    const shapesOf = (el: Element) =>
      el.tagName.toLowerCase() === 'g' ? Array.from(el.querySelectorAll('path, rect, polygon, circle')) : [el];
    // 未開放的格子：停用色＋not-allowed（放大、縮小都畫）
    closedIds.forEach(id => {
      const el = svgElement.querySelector(`#${id}`);
      if (!el) return;
      shapesOf(el).forEach(s => s.classList.add('area-block', 'is-closed'));
      if (el.tagName.toLowerCase() === 'g') (el as HTMLElement).style.cursor = 'not-allowed';
    });
    // 整區都沒有開放中的格子（例：後陽台未開放）；資料載入前不判定
    const openAreas = new Set(Object.values(blocksData).map(b => b.area));
    const isAreaClosed = (key: string) => Object.keys(blocksData).length > 0 && !openAreas.has(key);


    // --- 2. Apply Logic based on Zoom State ---
    svgElement.classList.toggle('is-zoomed', !!selectedSubCategory); // CSS 依此切換已借走格子的游標
    if (selectedSubCategory) {
      // ===== ZOOMED-IN STATE =====

      // a) Apply zoom transform
      const areaKey = subCategoryToAreaKey[selectedSubCategory];
      if (mobile) svgElement.style.transform = 'none';
      else if (areaKey && zoomConfigs[areaKey]) {
        const config = zoomConfigs[areaKey];
        svgElement.style.transform = `scale(${config.scale}) translate(${config.translateX}%, ${config.translateY}%)`;
      }

      // b) Dim other *main areas*
      Object.entries(areaMapping).forEach(([areaId, areaData]) => {
        const group = svgElement.querySelector(`#${areaId}`);
        if (group) {
          const isCurrent = areaData.subCategoryId === selectedSubCategory;
          (group as HTMLElement).style.opacity = isCurrent ? '1' : '0.2';
          // 放大到整區未開放的區域：整區（含格子上的文字）都是 not-allowed
          if (isCurrent && isAreaClosed(areaData.key)) (group as HTMLElement).style.cursor = 'not-allowed';
        }
      });
      
      // c) Style and add listeners to individual blocks
      Object.keys(blocksData).forEach(blockId => {
        const blockElement = svgElement.querySelector(`#${blockId}`);
        if (blockElement) {
          const blockData = blocksData[blockId];
          const blockSubCategory = areaToSubCategory[blockData.area];
          const isInCurrentArea = blockSubCategory === selectedSubCategory;
          const isRented = rentedBlocks.includes(blockId);
          const isPartial = partialBlocks.includes(blockId);
          const isInCart = cartBlocks.includes(blockId);
          const isSelectedButNotInCart = selectedBlocks.includes(blockId) && !isInCart;

          // 找出需要套用樣式的所有元素
          const isGroupElement = blockElement.tagName.toLowerCase() === 'g';
          const elementsToStyle = isGroupElement
            ? Array.from(blockElement.querySelectorAll('path, rect, polygon, circle'))
            : [blockElement];

          // 先清除所有狀態 class（確保乾淨的狀態）
          elementsToStyle.forEach(el => {
            el.classList.remove('is-available', 'is-selected', 'is-rented', 'is-partial', 'is-interactive', 'is-disabled');
          });

          // 再添加新的狀態 class
          elementsToStyle.forEach(el => {
            el.classList.add('area-block');
            if (isRented) {
              el.classList.add('is-rented');
            } else if (isPartial && isInCurrentArea && !isInCart) {
              // 部分時段（橘）：點了開選段 popup
              el.classList.add('is-partial', 'is-interactive');
            } else if (isInCart) {
              // 已加入購物車的區塊顯示為已選擇狀態（綠色），且可以點擊移除
              el.classList.add('is-selected', 'is-interactive');
            } else if (!isInCurrentArea) {
              // 不在當前選擇區域內的區塊：禁用狀態（暗灰色，30% 不透明度）
              el.classList.add('is-disabled');
            } else {
              // 在當前選擇區域內的區塊：可互動
              // 選中但未加入購物車的區塊顯示為選中狀態（綠色）
              el.classList.add(isSelectedButNotInCart ? 'is-selected' : 'is-available', 'is-interactive');
            }
          });

          // 設置 <g> 元素的 cursor（如果是 group）：可選 pointer、已借走 not-allowed、其他區域 default
          if (isGroupElement) {
            (blockElement as HTMLElement).style.cursor =
              !isInCurrentArea ? 'default' : isRented ? 'not-allowed' : 'pointer';
          }

          // 只有在當前區域內、未租出的區塊才能被選擇（包含已在購物車中的，點擊可移除）
          if (isInCurrentArea && !isRented && (onBlockSelect || onPartialClick)) {
            const clickHandler = (e: Event) => {
              e.stopPropagation();
              // 橘格（部分時段、還沒在購物車）→ 開選段 popup；其餘照舊選取／移除
              if (isPartial && !isInCart && onPartialClick) onPartialClick(blockId);
              else onBlockSelect?.(blockId);
            };
            addEventListener(blockElement, 'click', clickHandler);
            if (mobile) {
              blockElement.setAttribute('data-map-keyboard', '')
              blockElement.setAttribute('tabindex', '0')
              blockElement.setAttribute('role', 'button')
              blockElement.setAttribute('aria-label', blockId)
              if (isPartial && !isInCart) blockElement.setAttribute('aria-haspopup', 'dialog')
              else blockElement.setAttribute('aria-pressed', String(isInCart || isSelectedButNotInCart))
              addEventListener(blockElement, 'keydown', e => {
                const { key, repeat } = e as KeyboardEvent
                if (repeat || (key !== 'Enter' && key !== ' ')) return
                e.preventDefault()
                clickHandler(e)
              })
            }
          }
        }
      });

    } else {
      // ===== ZOOMED-OUT STATE =====
      svgElement.style.transform = 'scale(1) translate(0%, 0%)';

      // 在外層顯示購物車中的區塊
      Object.keys(blocksData).forEach(blockId => {
        const blockElement = svgElement.querySelector(`#${blockId}`);
        if (blockElement) {
          const isInCart = cartBlocks.includes(blockId);
          const isRented = rentedBlocks.includes(blockId);
          const isPartial = partialBlocks.includes(blockId);

          const elementsToStyle = blockElement.tagName.toLowerCase() === 'g'
            ? Array.from(blockElement.querySelectorAll('path, rect, polygon, circle'))
            : [blockElement];

          // 先清除所有狀態 class
          elementsToStyle.forEach(el => {
            el.classList.remove('is-available', 'is-selected', 'is-rented', 'is-partial', 'is-interactive', 'is-disabled');
          });

          // 再添加新的狀態 class
          elementsToStyle.forEach(el => {
            el.classList.add('area-block');
            if (isRented) {
              el.classList.add('is-rented');
            } else if (isPartial && !isInCart) {
              el.classList.add('is-partial');
            } else if (isInCart) {
              el.classList.add('is-selected');
            } else {
              el.classList.add('is-available');
            }
          });
        }
      });

      Object.entries(areaMapping).forEach(([areaId, areaData]) => {
        const group = svgElement.querySelector(`#${areaId}`);
        if (group) {
          (group as HTMLElement).style.cursor = 'pointer';

          if (onAreaClick) {
            const clickHandler = (e: Event) => {
              e.stopPropagation();
              onAreaClick(areaData.subCategoryId);
            };
            addEventListener(group, 'click', clickHandler);
          }

          // 押金以 DB 為準（後台整區改）：取該區任一格，查無才用上面的預設值
          const deposit = Object.values(blocksData).find(b => b.area === areaData.key)?.deposit ?? areaData.deposit;
          const closed = isAreaClosed(areaData.key);
          const mouseEnterHandler = (e: MouseEvent) => {
            window.clearTimeout(hideTimer.current)
            setTooltip({ visible: true, x: e.clientX, y: e.clientY, ...areaData, deposit, closed })
          };
          const mouseMoveHandler = (e: MouseEvent) => setTooltip(prev => ({ ...prev, x: e.clientX, y: e.clientY }));
          const mouseLeaveHandler = () => {
            window.clearTimeout(hideTimer.current)
            hideTimer.current = window.setTimeout(() => setTooltip(prev => ({ ...prev, visible: false })), 100)
          };

          addEventListener(group, 'mouseenter', mouseEnterHandler as (e: Event) => void);
          addEventListener(group, 'mousemove', mouseMoveHandler as (e: Event) => void);
          addEventListener(group, 'mouseleave', mouseLeaveHandler);
        }
      });
    }
  }, [svgElement, selectedSubCategory, onAreaClick, onBlockSelect, selectedBlocks, rentedBlocks, cartBlocks, partialBlocks, onPartialClick, blocksData, closedIds, mobile]);


  return (
    <>
      <div
        ref={containerRef}
        // 手機選了區：地圖比框高，在這個框裡上下捲，不帶動外面的頁面。class 不跟著選的區變：換區的動畫要先量到換之前的位置
        className="flex h-full w-full items-center justify-center overflow-hidden max-md:touch-pan-y max-md:overflow-y-auto max-md:overscroll-contain"
      >
        {!svgContent && <p className="text-center text-gray-light">{t('Loading floor plan...', '載入平面圖中...')}</p>}
      </div>

      {/* 滑進一區出現、離開消失：同下拉選單的縮放（pop-in／usePopExit，2026-12-15 Bernard），起點＝左上角（貼著游標那一角）。
          相鄰的區之間移動只換內容、不重播 */}
      {!mobile && tooltip.visible && !selectedSubCategory && (
        <div
          ref={tipExit}
          className="pop-in origin-top-left fixed pointer-events-none z-50 bg-black/80 rounded-xl px-4 py-3 min-w-[200px]"
          style={{ left: tooltip.x + 16, top: tooltip.y + 16 }}
        >
          <p className="text-white text-sm font-normal mb-2">
            {areaName(tooltip.subCategoryId)}
          </p>
          <div className="flex justify-between items-center mb-1">
            <span className="text-gray-light text-xs">{t('Deposit/Pcs', '押金/塊')}</span>
            <span className="font-english text-white text-xs">NT$ {tooltip.deposit.toLocaleString()}</span>
          </div>
          <div className="border-t border-gray-mid my-3"></div>
          <div>
            <p className="text-white text-xs">
              {tooltip.closed ? t('This area is currently not open for booking', '此區域目前不開放租借') : t('Click to Book', '點擊區塊以開始租借')}
            </p>
          </div>
        </div>
      )}
    </>
  );
};

export default SpaceAreaMap;
