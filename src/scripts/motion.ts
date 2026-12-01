const ASCII_GLYPHS = '·.:-=+*#';

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getMotionScale(): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--motion-scale')
    .trim();
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function readMotionMs(varName: string, fallbackMs: number, applyScale = true): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim();
  const parsed = parseFloat(raw);
  const base = Number.isFinite(parsed) && parsed >= 0 ? parsed : fallbackMs;
  return applyScale ? base * getMotionScale() : base;
}

/**
 * Splits a heading's text nodes into masked word spans so each word can rise
 * cleanly from behind an overflow-hidden baseline clip while preserving inline
 * markup and screen-reader accessibility.
 */
function prepareMaskedText(el: HTMLElement): void {
  if (el.dataset.textPrepared === 'true') return;

  const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!rawText) return;
  if (!el.getAttribute('aria-label')) {
    el.setAttribute('aria-label', rawText);
  }

  let wordIndex = 0;

  function processNode(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue || '';
      if (!value.trim()) return;

      const frag = document.createDocumentFragment();
      const parts = value.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
        } else {
          const mask = document.createElement('span');
          mask.className = 'tr-mask';
          mask.setAttribute('aria-hidden', 'true');

          const word = document.createElement('span');
          word.className = 'tr-word';
          word.style.setProperty('--tr-i', String(wordIndex++));
          word.textContent = part;

          mask.appendChild(word);
          frag.appendChild(mask);
        }
      }
      node.parentNode?.replaceChild(frag, node);
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as HTMLElement;
      if (childEl.classList.contains('tr-mask')) return;
      if (childEl.tagName === 'A' && !childEl.getAttribute('aria-label')) {
        const linkText = (childEl.textContent || '').replace(/\s+/g, ' ').trim();
        if (linkText) childEl.setAttribute('aria-label', linkText);
      }
      Array.from(childEl.childNodes).forEach(processNode);
    }
  }

  Array.from(el.childNodes).forEach(processNode);
  el.dataset.textPrepared = 'true';
}

/**
 * Runs a crisp left-to-right ASCII glyph settle on short monospace labels
 * using the same glyph palette as the topographic ASCII canvas.
 */
function runAsciiDecode(el: HTMLElement): void {
  if (el.dataset.asciiDone === 'true') return;
  const target = el.dataset.asciiTarget ?? (el.textContent || '');
  if (!target.trim()) return;

  el.dataset.asciiTarget = target;
  el.dataset.asciiDone = 'true';

  if (prefersReducedMotion()) {
    el.textContent = target;
    return;
  }

  const scale = getMotionScale();
  const baseDuration = el.dataset.asciiDuration
    ? Number(el.dataset.asciiDuration)
    : readMotionMs('--motion-ascii-duration', 380, false);
  const duration = Math.max(40, baseDuration * scale);
  const delay = Number(el.dataset.asciiDelay || 0) * scale;
  const chars = Array.from(target);

  const startDecode = () => {
    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const settledCount = Math.floor(eased * chars.length);

      let out = '';
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (ch === ' ' || ch === '/' || ch === '·' || i < settledCount) {
          out += ch;
        } else if (i < settledCount + 4) {
          const seed = Math.floor((elapsed * 0.045 + i * 3.17)) % ASCII_GLYPHS.length;
          out += ASCII_GLYPHS[Math.abs(seed)];
        } else {
          out += ASCII_GLYPHS[i % 4];
        }
      }

      el.textContent = out;

      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = target;
      }
    };
    requestAnimationFrame(tick);
  };

  if (delay > 0) {
    window.setTimeout(startDecode, delay);
  } else {
    startDecode();
  }
}

/**
 * Smoothly counts numeric telemetry values from 0 to their target while
 * preserving prefixes/suffixes (e.g. "~40.4k", "25+", "624").
 */
function runMetricCountUp(el: HTMLElement, delayMs: number): void {
  if (el.dataset.metricCounted === 'true') return;
  const targetText = el.dataset.metricTarget ?? (el.textContent || '').trim();
  el.dataset.metricTarget = targetText;
  el.dataset.metricCounted = 'true';

  if (prefersReducedMotion()) {
    el.textContent = targetText;
    return;
  }

  const match = targetText.match(/^([^\d.-]*)(-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return;

  const [, prefix, numStr, suffix] = match;
  const targetNum = parseFloat(numStr);
  const decimals = numStr.includes('.') ? numStr.split('.')[1].length : 0;
  const duration = Math.max(80, readMotionMs('--motion-metric-duration', 680));

  const begin = () => {
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      // easeOutExpo
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = targetNum * eased;
      const formatted =
        decimals > 0 ? current.toFixed(decimals) : String(Math.round(current));
      el.textContent = `${prefix}${formatted}${suffix}`;
      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = targetText;
      }
    };
    requestAnimationFrame(tick);
  };

  if (delayMs > 0) {
    window.setTimeout(begin, delayMs);
  } else {
    begin();
  }
}

let activeObserver: IntersectionObserver | null = null;
let fallbackTimer = 0;

function revealElement(el: HTMLElement): void {
  if (el.classList.contains('is-visible')) return;
  el.classList.add('is-visible');

  if (el.hasAttribute('data-ascii-decode')) {
    runAsciiDecode(el);
  }

  // Trigger nested ASCII decodes marked to follow this reveal container
  el.querySelectorAll<HTMLElement>('[data-ascii-decode]').forEach((child) => {
    runAsciiDecode(child);
  });

  // Trigger metric bars & synced value count-ups inside telemetry blocks
  if (el.hasAttribute('data-metrics-group')) {
    const metricStagger = readMotionMs('--motion-metric-stagger', 75);
    const values = el.querySelectorAll<HTMLElement>('[data-metric-value]');
    values.forEach((valEl, idx) => {
      runMetricCountUp(valEl, idx * metricStagger);
    });
  }
}

export function initMotion(): void {
  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
  }
  if (fallbackTimer) {
    window.clearTimeout(fallbackTimer);
    fallbackTimer = 0;
  }

  const reduced = prefersReducedMotion();
  const root = document.documentElement;
  root.classList.toggle('js-motion', !reduced);

  // Prepare masked word headings before observing
  document.querySelectorAll<HTMLElement>('[data-text-reveal]').forEach((el) => {
    if (!reduced) {
      prepareMaskedText(el);
    }
  });

  // Assign stagger indices to children inside [data-reveal-stagger]
  document.querySelectorAll<HTMLElement>('[data-reveal-stagger]').forEach((container) => {
    const step = Number(container.dataset.revealStep || 34);
    const baseDelay = Number(container.dataset.revealBase || 0);
    Array.from(container.children).forEach((child, idx) => {
      if (child instanceof HTMLElement) {
        child.style.setProperty('--stagger-delay', `${baseDelay + idx * step}ms`);
      }
    });
  });

  // Assign stagger indices to telemetry bars (base ms; CSS multiplies by --motion-scale)
  const metricStaggerBase = readMotionMs('--motion-metric-stagger', 75, false);
  document.querySelectorAll<HTMLElement>('[data-metrics-group]').forEach((group) => {
    group.querySelectorAll<HTMLElement>('[data-metric-bar]').forEach((bar, idx) => {
      bar.style.setProperty('--bar-delay', `${idx * metricStaggerBase}ms`);
    });
  });

  const targets = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-reveal], [data-reveal-stagger], [data-text-reveal], [data-metrics-group], [data-divider-reveal], [data-ascii-decode]',
    ),
  );

  // Only observe standalone [data-ascii-decode] elements not inside another reveal container
  const observedTargets = targets.filter((el) => {
    if (
      el.hasAttribute('data-ascii-decode') &&
      !el.hasAttribute('data-reveal') &&
      !el.hasAttribute('data-text-reveal')
    ) {
      const parentReveal = el.parentElement?.closest(
        '[data-reveal], [data-text-reveal], [data-metrics-group]',
      );
      return !parentReveal;
    }
    return true;
  });

  if (reduced) {
    observedTargets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const vh = window.innerHeight || 800;
  const immediate: HTMLElement[] = [];
  const deferred: HTMLElement[] = [];

  for (const el of observedTargets) {
    if (el.hasAttribute('data-reveal-immediate')) {
      immediate.push(el);
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < vh * 0.94 && rect.bottom > 0) {
      immediate.push(el);
    } else {
      deferred.push(el);
    }
  }

  // Trigger above-the-fold reveals cleanly on the next animation frame
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      immediate.forEach(revealElement);
    });
  });

  if (deferred.length > 0 && 'IntersectionObserver' in window) {
    activeObserver = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target instanceof HTMLElement) {
            revealElement(entry.target);
            obs.unobserve(entry.target);
          }
        }
      },
      {
        rootMargin: '0px 0px -6% 0px',
        threshold: 0.06,
      },
    );

    deferred.forEach((el) => activeObserver?.observe(el));
  } else {
    deferred.forEach(revealElement);
  }
}

document.addEventListener('astro:page-load', initMotion);
