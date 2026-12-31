/**
 * GovtMatch — Mobile Virtual Keyboard & Bottom-Nav Guard
 * Hides the fixed mobile bottom navigation bar whenever the software keyboard opens
 * (iOS Safari, Android Chrome, Firefox Android, Installed PWA) without false-triggering
 * on pinch-zoom. Zero external dependencies.
 */

const NON_TEXT_TYPES = new Set([
  'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
]);

function isVirtualKeyboardTrigger(el) {
  if (!el || el.readOnly || el.disabled) return false;
  if (el.getAttribute?.('inputmode') === 'none') return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_TYPES.has((el.type || 'text').toLowerCase());
}

export function initMobileKeyboardGuards() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  if (!window.matchMedia('(pointer: coarse)').matches) return;

  const root = document.documentElement;
  let blurTimer = null;
  let baselineHeight = window.innerHeight;

  const setKeyboardState = (open, offsetPx = 0) => {
    root.classList.toggle('kb-open', Boolean(open));
    root.style.setProperty('--gm-kb-offset', `${Math.max(0, Math.round(offsetPx))}px`);
  };

  document.addEventListener('focusin', (e) => {
    if (!isVirtualKeyboardTrigger(e.target)) return;
    clearTimeout(blurTimer);
    setKeyboardState(true, 0);
  });

  document.addEventListener('focusout', () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (!isVirtualKeyboardTrigger(document.activeElement)) {
        setKeyboardState(false, 0);
      }
    }, 150);
  });

  const vv = window.visualViewport;
  if (vv) {
    const syncViewport = () => {
      if (vv.scale > 1.05) return;
      baselineHeight = Math.max(baselineHeight, window.innerHeight);
      const occluded = window.innerHeight - vv.height - vv.offsetTop;
      const layoutShrank = baselineHeight - vv.height;
      const kbVisible = occluded > 140 || (layoutShrank > 140 && isVirtualKeyboardTrigger(document.activeElement));
      setKeyboardState(kbVisible, occluded > 140 ? occluded : 0);
    };
    vv.addEventListener('resize', syncViewport, { passive: true });
    vv.addEventListener('scroll', syncViewport, { passive: true });
  }

  window.addEventListener('orientationchange', () => {
    baselineHeight = window.innerHeight;
    setKeyboardState(false, 0);
  });
}
