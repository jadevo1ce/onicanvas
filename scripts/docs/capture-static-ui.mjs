import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
import { createServer } from 'vite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const staticUiDirectory = path.join(projectRoot, 'public/docs/static-ui');
const loopOnly = process.argv.includes('--loop-only');
const breakpointsOnly = process.argv.includes('--breakpoints-only');
const settlementOnly = process.argv.includes('--settlement-only') || breakpointsOnly || loopOnly;
const assetPath = settlementOnly ? 'settlement-assets' : 'buildings-palette/assets';
const assetsDirectory = path.join(staticUiDirectory, assetPath);
const runtimeCssName = settlementOnly ? 'settlement-runtime.css' : 'runtime.css';
const runtimeCssFile = path.join(staticUiDirectory, runtimeCssName);
const driverFixture = path.join(projectRoot, 'scripts/docs/fixtures/quick-start-driver.canvas.json');
const materialFixture = path.join(projectRoot, 'scripts/docs/fixtures/quick-start-material.canvas.json');
const solveFixture = path.join(projectRoot, 'scripts/docs/fixtures/quick-start-solve.canvas.json');
const host = '127.0.0.1';
const preferredPort = 4179;
const session = `oni-docs-static-ui-${process.pid}`;
const themes = ['light', 'dark'];
const settlementCases = settlementOnly
  ? JSON.parse(await readFile(path.join(projectRoot, 'public/docs/examples/settlement-results.json'), 'utf8')).cases
    .filter(({ resource }) => loopOnly ? resource.startsWith('breakpoint-loop-')
      : breakpointsOnly ? resource.startsWith('breakpoint-') : true)
  : [];
const isCanvasResource = (resource) => resource === 'solve-canvas' || resource.startsWith('breakpoint-') || resource.startsWith('process-all-');

function runPlaywright(args, { raw = false } = {}) {
  return new Promise((resolve, reject) => {
    const cliArgs = [
      '--yes',
      '--package',
      '@playwright/cli@0.1.18',
      'playwright-cli',
      '--session',
      session,
      ...(raw ? ['--raw'] : []),
      ...args,
    ];
    const child = spawn('npx', cliArgs, {
      cwd: projectRoot,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`playwright-cli ${args[0]} failed (${code})\n${stderr}\n${stdout}`));
    });
  });
}

function optimizedAssetName(source) {
  const baseName = path.basename(source, path.extname(source)).replaceAll(/[^a-zA-Z0-9_-]/g, '-');
  const digest = createHash('sha1').update(source).digest('hex').slice(0, 8);
  return `${baseName}-${digest}.webp`;
}

async function optimizeImageAssets(captures) {
  const uniqueSources = [...new Set(captures.flatMap((capture) => capture.imageSources))]
    .filter((source) => source.startsWith('/oni-icons/'));
  await mkdir(assetsDirectory, { recursive: true });
  await Promise.all(uniqueSources.map(async (source) => {
    const sourceFile = path.join(projectRoot, 'public', source.slice(1));
    await sharp(sourceFile)
      .resize(112, 112, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 86, alphaQuality: 100, effort: 5 })
      .toFile(path.join(assetsDirectory, optimizedAssetName(source)));
  }));

  return captures.map((capture) => ({
    ...capture,
    markup: uniqueSources.reduce(
      (html, source) => html.replaceAll(
        source,
        `/docs/static-ui/${assetPath}/${optimizedAssetName(source)}`,
      ),
      capture.markup,
    ),
  }));
}

function resourceCss(resource, device) {
  const shared = `
    html, body {
      margin: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--color-canvas);
    }
    #oni-static-ui-root {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    #oni-static-ui-root button { cursor: default !important; }
    #oni-static-ui-root input {
      cursor: default !important;
      pointer-events: none !important;
    }
  `;
  if (resource.endsWith('-node')) {
    return `${shared}
      html, body {
        background: transparent !important;
      }
      #oni-static-ui-root {
        display: grid;
        place-items: center;
        padding: 36px;
        box-sizing: border-box;
        overflow: visible;
        background: transparent;
      }
      #oni-static-ui-root > .react-flow__node {
        position: relative !important;
        inset: auto !important;
        transform: none !important;
        width: max-content !important;
      }
      #oni-static-ui-root .oni-select-caret { display: block !important; }
    `;
  }
  if (isCanvasResource(resource)) {
    return `${shared}
      #oni-static-ui-root {
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      #oni-static-ui-root.is-panning { cursor: grabbing; }
      #oni-static-ui-root > .react-flow {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
      }
      #oni-static-ui-root .react-flow__attribution { display: none !important; }
      #oni-static-ui-root .oni-auto-solve-text,
      #oni-static-ui-root .oni-auto-solve-divider { display: none !important; }
      #oni-static-ui-root .oni-main-zoom {
        position: absolute !important;
        inset: auto 12px 12px auto !important;
        z-index: 50 !important;
        display: flex !important;
        padding: 2px 4px;
        border-radius: 7px;
        background: color-mix(in srgb, var(--color-paper) 88%, transparent);
        box-shadow: 0 1px 8px rgba(0, 0, 0, 0.16);
        backdrop-filter: blur(6px);
      }
      #oni-static-ui-root .oni-main-zoom .oni-zoom-step,
      #oni-static-ui-root .oni-main-zoom .oni-zoom-reset {
        display: block !important;
        cursor: pointer !important;
        pointer-events: auto !important;
      }
      #oni-static-ui-root .oni-doc-count {
        font-size: 22px !important;
        line-height: 1.3 !important;
      }
    `;
  }
  if (resource === 'solve-summary') {
    const summarySelector = device === 'wide' ? '.oni-balance-bar' : '.oni-mobile-balance-strip';
    return `${shared}
      html, body { background: transparent !important; }
      #oni-static-ui-root { overflow-x: auto; background: transparent; }
      #oni-static-ui-root > ${summarySelector} {
        display: flex !important;
        position: relative !important;
        inset: auto !important;
        box-sizing: border-box;
        width: max-content !important;
        min-width: 100% !important;
        padding: 10px 12px !important;
      }
    `;
  }
  if (resource === 'categories' && device === 'wide') {
    return `${shared}
      html, body { background: transparent !important; }
      #oni-static-ui-root { overflow-x: auto; background: transparent; }
      #oni-static-ui-root > .oni-desktop-category-bar {
        display: flex !important;
        position: relative !important;
        inset: auto !important;
        box-sizing: border-box;
        width: max-content;
        min-width: 100%;
        padding: 12px 12px 10px;
        align-items: flex-end;
        justify-content: center;
      }
    `;
  }
  if (resource === 'categories') {
    return `${shared}
      html, body { background: transparent !important; }
      #oni-static-ui-root { background: transparent; }
      #oni-static-ui-root > section.oni-mobile-page {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        min-height: 0 !important;
      }
    `;
  }
  if (resource.endsWith('-panel')) {
    return `${shared}
      #oni-static-ui-root > aside.oni-floating-panel {
        display: flex !important;
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
      }
      #oni-static-ui-root .oni-desktop-panel-close { display: ${device === 'wide' ? 'flex' : 'none'} !important; }
      #oni-static-ui-root .oni-doc-focus {
        position: relative !important;
        z-index: 1 !important;
        border-color: var(--color-accent) !important;
        box-shadow: 0 0 0 3px var(--color-focus-ring), 0 0 0 7px color-mix(in srgb, var(--color-accent) 34%, transparent) !important;
      }
    `;
  }
  if (resource === 'buildings' && device === 'wide') {
    return `${shared}
      #oni-static-ui-root > aside.oni-floating-panel {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
      }
      #oni-static-ui-root .oni-desktop-panel-close { display: flex !important; }
    `;
  }
  return `${shared}
    #oni-static-ui-root > section.oni-mobile-page {
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      min-height: 0 !important;
    }
  `;
}

function buildStaticDocument({ capture, theme }) {
  const { resource, device, locale, markup, width, height, itemCount } = capture;
  const themeColor = theme === 'dark' ? '#202124' : '#fcfcfa';
  const lazyImageLoader = `
    const scroller = document.querySelector('#oni-static-ui-root .oni-scroll');
    const images = document.querySelectorAll('#oni-static-ui-root img[data-src]');
    const load = (image) => {
      image.src = image.dataset.src;
      image.removeAttribute('data-src');
    };
    if ('IntersectionObserver' in window && scroller) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          load(entry.target);
          observer.unobserve(entry.target);
        });
      }, { root: scroller, rootMargin: '240px 0px' });
      images.forEach((image) => observer.observe(image));
    } else {
      images.forEach(load);
    }
  `;
  const canvasCenteringScript = isCanvasResource(resource) ? `
    const initializeSolvedCanvas = () => {
      const root = document.querySelector('#oni-static-ui-root');
      const viewport = root?.querySelector('.react-flow__viewport');
      const nodes = Array.from(root?.querySelectorAll('.react-flow__node') ?? []);
      if (!root || !viewport || nodes.length === 0) return;
      const match = viewport.style.transform.match(/translate\\(([-0-9.]+)px,\\s*([-0-9.]+)px\\)\\s*scale\\(([-0-9.]+)\\)/);
      if (!match) return;
      let x = Number(match[1]);
      let y = Number(match[2]);
      let zoom = Number(match[3]);
      let fittedView = null;
      const expandedView = new URLSearchParams(window.location.search).get('view') === 'expanded';
      if (expandedView) {
        window.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          window.parent.postMessage({ type: 'oni-doc-canvas-escape' }, new URL(window.location.href).origin);
        });
      }

      const zoomButtons = Array.from(root.querySelectorAll('.oni-main-zoom button'));
      const zoomSteps = zoomButtons.filter((button) => button.classList.contains('oni-zoom-step'));
      const zoomReset = root.querySelector('.oni-main-zoom .oni-zoom-reset');
      zoomButtons.forEach((button) => { button.disabled = false; });

      const render = () => {
        viewport.style.transform = 'translate(' + x + 'px, ' + y + 'px) scale(' + zoom + ')';
        const defaultZoom = fittedView?.zoom ?? zoom;
        const displayedZoom = Math.round(expandedView ? 100 * zoom : 50 * zoom / defaultZoom);
        if (zoomReset) {
          zoomReset.textContent = displayedZoom + '%';
          if (expandedView) zoomReset.title = document.documentElement.lang === 'en' ? 'Fit graph' : '查看全图';
          zoomReset.setAttribute(
            'aria-label',
            (document.documentElement.lang === 'en' ? 'Current zoom ' : '当前缩放 ') + displayedZoom + '%'
              + (expandedView ? (document.documentElement.lang === 'en' ? '; fit graph' : '，查看全图') : ''),
          );
        }
        if (zoomSteps[0]) zoomSteps[0].disabled = zoom <= (expandedView ? Math.min(0.1, defaultZoom) : defaultZoom) + 0.0001;
        if (zoomSteps.at(-1)) zoomSteps.at(-1).disabled = zoom >= (expandedView ? 2 : defaultZoom * 2) - 0.0001;
      };

      const fit = () => {
        // External input/output badges extend beyond the node's own box.
        const content = [...nodes, ...nodes.flatMap(node => [...node.querySelectorAll('*')]),
          ...root.querySelectorAll('[data-oni-edge-label]')];
        const boxes = content.map(element => element.getBoundingClientRect())
          .filter(box => box.width > 0 && box.height > 0);
        const left = Math.min(...boxes.map((box) => box.left));
        const right = Math.max(...boxes.map((box) => box.right));
        const top = Math.min(...boxes.map((box) => box.top));
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        const rootBox = root.getBoundingClientRect();
        if (!expandedView && ${resource.startsWith('breakpoint-loop-')}) {
          // Keep the supplied loop layout and the same camera with and without the port.
          const narrow = rootBox.width < 600;
          zoom = narrow ? 0.7 : Math.min(0.95, (rootBox.width - 28) / 680, (rootBox.height - 56) / 570);
          x = rootBox.width / 2 - (narrow ? 2935 : 3030) * zoom;
          y = (rootBox.height - 32) / 2 + 817 * zoom;
          fittedView = { x, y, zoom };
          render();
          return;
        }
        if (!expandedView && ${resource.startsWith('breakpoint-') && !resource.startsWith('breakpoint-loop-')}) {
          if (${resource.startsWith('breakpoint-hatch-')}) {
            // Start at the cut and its consumers; the source remains available by panning.
            const narrow = rootBox.width < 600;
            zoom = narrow ? 0.52 : Math.min(0.75, (rootBox.width - 40) / 1500, (rootBox.height - 48) / 480);
            x = rootBox.width / 2 - (narrow ? 875 : 1300) * zoom;
            y = (rootBox.height - 32) / 2 - 210 * zoom;
            fittedView = { x, y, zoom };
            render();
            return;
          }
          // Preserve the author's layout and the same camera in all three comparisons.
          // Small screens start at the two boundaries; the entire graph remains pannable.
          const narrow = rootBox.width < 600;
          zoom = narrow ? 0.5 : Math.min(0.9, (rootBox.width - 48) / 1250, (rootBox.height - 64) / 710);
          x = rootBox.width / 2 - (narrow ? 1480 : 1190) * zoom;
          y = (rootBox.height - 32) / 2 - (narrow ? 420 : 515) * zoom;
          fittedView = { x, y, zoom };
          render();
          return;
        }
        if (!expandedView && ${resource.startsWith('process-all-eggs-')} && rootBox.width < 600) {
          // Focus the lesson on the hatch-to-egg route; side products remain available by panning.
          zoom = 0.55;
          x = rootBox.width / 2 - 340 * zoom;
          y = (rootBox.height - 40) / 2 - 220 * zoom;
          fittedView = { x, y, zoom };
          render();
          return;
        }
        const naturalWidth = Math.max(1, (right - left) / zoom);
        const naturalHeight = Math.max(1, (bottom - top) / zoom);
        const graphCenterX = ((left + right) / 2 - rootBox.left - x) / zoom;
        const graphCenterY = ((top + bottom) / 2 - rootBox.top - y) / zoom;
        const narrow = rootBox.width < 600;
        const safeLeft = expandedView ? 24 : narrow ? 34 : 82;
        const safeRight = expandedView ? 24 : narrow ? 54 : 122;
        const safeTop = 18;
        const safeBottom = narrow ? 58 : 54;
        const availableWidth = Math.max(1, rootBox.width - safeLeft - safeRight);
        const availableHeight = Math.max(1, rootBox.height - safeTop - safeBottom);
        zoom = Math.min(expandedView ? 1.5 : 0.72, availableWidth / naturalWidth, availableHeight / naturalHeight);
        x = safeLeft + availableWidth / 2 - graphCenterX * zoom;
        y = safeTop + availableHeight / 2 - graphCenterY * zoom;
        fittedView = { x, y, zoom };
        render();
      };

      const zoomAt = (nextZoom, pointX, pointY) => {
        const defaultZoom = fittedView?.zoom ?? zoom;
        nextZoom = Math.min(expandedView ? 2 : defaultZoom * 2, Math.max(expandedView ? Math.min(0.1, defaultZoom) : defaultZoom, nextZoom));
        const ratio = nextZoom / zoom;
        x = pointX - (pointX - x) * ratio;
        y = pointY - (pointY - y) * ratio;
        zoom = nextZoom;
        render();
      };

      root.addEventListener('wheel', (event) => {
        event.preventDefault();
        const box = root.getBoundingClientRect();
        const factor = Math.exp(-event.deltaY * 0.0015);
        zoomAt(zoom * factor, event.clientX - box.left, event.clientY - box.top);
      }, { passive: false });

      let pointer = null;
      root.addEventListener('pointerdown', (event) => {
        if (event.target.closest('.oni-main-zoom')) return;
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
        root.classList.add('is-panning');
        root.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      root.addEventListener('pointermove', (event) => {
        if (!pointer || pointer.id !== event.pointerId) return;
        x += event.clientX - pointer.x;
        y += event.clientY - pointer.y;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        render();
      });
      const stopPanning = (event) => {
        if (!pointer || pointer.id !== event.pointerId) return;
        pointer = null;
        root.classList.remove('is-panning');
      };
      root.addEventListener('pointerup', stopPanning);
      root.addEventListener('pointercancel', stopPanning);

      zoomSteps[0]?.addEventListener('click', () => {
        const box = root.getBoundingClientRect();
        zoomAt(zoom / 1.2, box.width / 2, box.height / 2);
      });
      zoomSteps.at(-1)?.addEventListener('click', () => {
        const box = root.getBoundingClientRect();
        zoomAt(zoom * 1.2, box.width / 2, box.height / 2);
      });
      zoomReset?.addEventListener('click', () => {
        if (!fittedView) return;
        ({ x, y, zoom } = fittedView);
        render();
      });

      requestAnimationFrame(fit);
      window.addEventListener('resize', () => requestAnimationFrame(fit));
    };
    requestAnimationFrame(initializeSolvedCanvas);
  ` : '';

  return `<!doctype html>
<html lang="${locale}" data-theme="${theme}" style="color-scheme: ${theme}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="${themeColor}" />
    <meta name="oni-static-ui" content="${resource}" />
    <meta name="oni-static-ui-device" content="${device}" />
    <meta name="oni-static-ui-size" content="${width}x${height}" />
    <meta name="oni-static-ui-items" content="${itemCount}" />
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/docs/static-ui/${runtimeCssName}" />
    <title>ONI Canvas — ${resource}</title>
    <style>${resourceCss(resource, device)}</style>
  </head>
  <body>
    <!-- Generated from the live interface by pnpm docs:capture-ui. -->
    <div id="oni-static-ui-root" class="oni-app-shell">${markup}</div>
    <script>${lazyImageLoader}${canvasCenteringScript}</script>
  </body>
</html>
`;
}

async function writeVariants(captures) {
  await Promise.all(captures.flatMap((capture) => themes.map(async (theme) => {
    const directory = path.join(
      staticUiDirectory,
      capture.resource,
      capture.device,
      capture.locale,
      theme,
    );
    await mkdir(directory, { recursive: true });
    const html = buildStaticDocument({ capture, theme }).replace(/[\t ]+$/gm, '');
    await writeFile(path.join(directory, 'index.html'), html, 'utf8');
  })));
}

const server = await createServer({
  root: projectRoot,
  logLevel: 'error',
  server: { host, port: preferredPort, strictPort: false },
});

try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Vite did not expose a local TCP address');
  const url = `http://${host}:${address.port}/`;

  await runPlaywright(['open', url]);
  const rawResult = await runPlaywright([
    'run-code',
    `async (page) => {
      const captures = [];
      let runtimeCss = '';

      const dismissNotice = async () => {
        const enterCanvas = page.getByRole('button', { name: /Enter Canvas|进入画布/ });
        if (await enterCanvas.count()) await enterCanvas.click();
      };

      const loadFixture = async (fixture, nodeId) => {
        await page.locator('input[type="file"][accept*="json"]').setInputFiles(fixture);
        const node = page.getByTestId('rf__node-' + nodeId);
        await node.waitFor({ state: 'visible' });
        await page.waitForTimeout(220);
        return node;
      };

      const importFixture = async (fixture, nodeId) => {
        const node = await loadFixture(fixture, nodeId);
        await node.dispatchEvent('click');
        await page.waitForTimeout(180);
      };

      const fitImportedCanvas = async () => {
        const scrollBack = page.getByRole('button', { name: /Back to content|Return to Content|回到内容/i });
        if (await scrollBack.isVisible().catch(() => false)) {
          await scrollBack.click();
          await page.waitForTimeout(180);
        }
      };

      const captureElement = async ({ resource, device, locale, selector, eagerImages }) => {
        const locator = page.locator(selector);
        await locator.waitFor({ state: 'visible', timeout: 30000 }).catch((error) => {
          throw new Error('Static UI source missing: ' + resource + '/' + device + '/' + locale + ' (' + selector + ')\\n' + error.message);
        });
        await page.waitForFunction(({ selector, eagerImages }) => Array.from(
          document.querySelectorAll(selector + ' img'),
        ).slice(0, eagerImages).every((image) => image.complete), { selector, eagerImages });

        const capture = await locator.evaluate((source, { resource, device, locale, eagerImages }) => {
          const clone = source.cloneNode(true);
          if (!(clone instanceof HTMLElement)) throw new Error('Could not clone static UI resource');
          clone.removeAttribute('style');
          if (resource.startsWith('breakpoint-')) {
            clone.querySelectorAll('.oni-select-caret').forEach((caret) => caret.remove());
            clone.querySelectorAll('[data-id="proc_28"] span.text-accent, [data-id="hatch"] span.text-accent')
              .forEach((count) => count.classList.add('oni-doc-count'));
            if (resource.startsWith('breakpoint-hatch-')) {
              // The ignored eggshell port is outside this food-chain illustration.
              clone.querySelector('[data-id="mat_10"]')?.remove();
            }
          }
          if (resource === 'solve-driver-panel') {
            const countInput = clone.querySelector('input[type="number"]');
            countInput?.classList.add('oni-doc-focus');
          }
          const imageSources = [];
          clone.querySelectorAll('img').forEach((image, index) => {
            const imageSource = image.getAttribute('src') ?? '';
            imageSources.push(imageSource);
            if (index < eagerImages) {
              image.src = imageSource;
              image.loading = 'eager';
            } else {
              image.removeAttribute('src');
              image.dataset.src = imageSource;
              image.loading = 'lazy';
            }
            image.decoding = 'async';
            image.draggable = false;
          });
          clone.querySelectorAll('button, input').forEach((control) => {
            control.setAttribute('tabindex', '-1');
            control.removeAttribute('draggable');
            control.removeAttribute('title');
          });
          const bounds = source.getBoundingClientRect();
          return {
            resource,
            device,
            locale,
            markup: clone.outerHTML,
            width: Math.round(bounds.width),
            height: Math.round(bounds.height),
            itemCount: clone.querySelectorAll('.oni-plan-tile, .oni-mobile-add-tile').length,
            imageSources,
          };
        }, { resource, device, locale, eagerImages });
        captures.push(capture);
      };

      if (${settlementOnly}) {
        for (const locale of ['zh-CN', 'en']) {
          await page.setViewportSize({ width: 1280, height: 920 });
          await page.evaluate((locale) => {
            localStorage.setItem('oni-canvas-theme', 'light');
            localStorage.setItem('oni-canvas-locale', locale);
          }, locale);
          await page.reload({ waitUntil: 'networkidle' });
          await dismissNotice();
          if (!runtimeCss) runtimeCss = await page.evaluate(() => Array.from(document.styleSheets).map((sheet) => {
            try { return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\\n'); }
            catch { return ''; }
          }).join('\\n'));
          for (const scenario of ${JSON.stringify(settlementCases)}) {
            await loadFixture(${JSON.stringify(path.join(projectRoot, 'public/docs/examples'))} + '/' + scenario.resource + '.canvas.json', scenario.anchor);
            await page.waitForFunction((scenario) => {
              const anchor = document.querySelector('[data-testid="rf__node-' + scenario.anchor + '"]');
              if (scenario.status === 'conflict') return !!document.querySelector('.react-flow [style*="--color-danger"]');
              const text = anchor?.textContent ?? '';
              // Phase changes do not display operating counts. Wait for the anchor and solved external balances.
              return (text.includes('× ') || /建 |Build /.test(text)) && !/待求|Pending/.test(text)
                && scenario.materials.filter(entry => entry.displayed !== 0).every(entry => {
                  const material = document.querySelector('[data-testid="rf__node-' + entry.id + '"]')?.textContent ?? '';
                  return material.replaceAll(',', '').includes(String(Math.abs(entry.displayed)));
                });
            }, scenario, { timeout: 45000 }).catch(async error => {
              throw new Error('Teaching example did not settle: ' + scenario.resource + '/' + locale + '\\n'
                + await page.locator('.react-flow').innerText() + '\\n' + error.message);
            });
            await fitImportedCanvas();
            await captureElement({ resource: scenario.resource, device: 'wide', locale, selector: '.react-flow', eagerImages: 200 });
          }
        }
        return { runtimeCss, captures };
      }

      for (const locale of ['zh-CN', 'en']) {
        await page.setViewportSize({ width: 1280, height: 1104 });
        await page.evaluate((locale) => {
          localStorage.setItem('oni-canvas-theme', 'light');
          localStorage.setItem('oni-canvas-locale', locale);
        }, locale);
        await page.reload({ waitUntil: 'networkidle' });
        await dismissNotice();
        if (!runtimeCss) {
          runtimeCss = await page.evaluate(() => Array.from(document.styleSheets).map((sheet) => {
            try { return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\\n'); }
            catch { return ''; }
          }).join('\\n'));
        }

        await captureElement({
          resource: 'categories', device: 'wide', locale,
          selector: '.oni-desktop-category-bar', eagerImages: 20,
        });
        const widePalette = page.locator('aside.oni-floating-panel:not(.oni-detail-panel)');
        if (!(await widePalette.isVisible())) {
          await page.getByRole('button', { name: locale === 'en' ? 'Buildings' : '建筑', exact: true }).click();
        }
        await captureElement({
          resource: 'buildings', device: 'wide', locale,
          selector: 'aside.oni-floating-panel:not(.oni-detail-panel)', eagerImages: 25,
        });

        await importFixture(${JSON.stringify(driverFixture)}, 'doc-driver');
        await captureElement({
          resource: 'driver-node', device: 'wide', locale,
          selector: '[data-testid="rf__node-doc-driver"]', eagerImages: 12,
        });
        await captureElement({
          resource: 'driver-panel', device: 'wide', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 28,
        });

        await importFixture(${JSON.stringify(materialFixture)}, 'doc-material');
        await captureElement({
          resource: 'material-node', device: 'wide', locale,
          selector: '[data-testid="rf__node-doc-material"]', eagerImages: 8,
        });
        await captureElement({
          resource: 'material-panel', device: 'wide', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 28,
        });

        await page.setViewportSize({ width: 920, height: 520 });
        await page.reload({ waitUntil: 'networkidle' });
        await dismissNotice();
        const solveDriver = await loadFixture(${JSON.stringify(solveFixture)}, 'proc_18');
        await fitImportedCanvas();
        await captureElement({
          resource: 'solve-canvas', device: 'wide', locale,
          selector: '.react-flow', eagerImages: 30,
        });
        await captureElement({
          resource: 'solve-summary', device: 'wide', locale,
          selector: '.oni-balance-bar', eagerImages: 20,
        });
        await solveDriver.dispatchEvent('click');
        await page.waitForTimeout(180);
        await captureElement({
          resource: 'solve-driver-panel', device: 'wide', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 24,
        });

        await page.setViewportSize({ width: 390, height: 844 });
        await page.reload({ waitUntil: 'networkidle' });
        await dismissNotice();
        await page.getByRole('button', { name: locale === 'en' ? 'Open add menu' : '打开添加菜单', exact: true }).click();
        await captureElement({
          resource: 'categories', device: 'narrow', locale,
          selector: 'section.oni-mobile-page', eagerImages: 20,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Buildings' : '建筑', exact: true }).click();
        await captureElement({
          resource: 'buildings', device: 'narrow', locale,
          selector: 'section.oni-mobile-page', eagerImages: 18,
        });

        await importFixture(${JSON.stringify(driverFixture)}, 'doc-driver');
        await captureElement({
          resource: 'driver-node', device: 'narrow', locale,
          selector: '[data-testid="rf__node-doc-driver"]', eagerImages: 12,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Configure' : '配置', exact: true }).click();
        await captureElement({
          resource: 'driver-panel', device: 'narrow', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 24,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Done' : '完成', exact: true }).click();

        await importFixture(${JSON.stringify(materialFixture)}, 'doc-material');
        await captureElement({
          resource: 'material-node', device: 'narrow', locale,
          selector: '[data-testid="rf__node-doc-material"]', eagerImages: 8,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Connect' : '连接', exact: true }).click();
        await captureElement({
          resource: 'material-panel', device: 'narrow', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 24,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Done' : '完成', exact: true }).click();

        const mobileSolveDriver = await loadFixture(${JSON.stringify(solveFixture)}, 'proc_18');
        await fitImportedCanvas();
        await captureElement({
          resource: 'solve-canvas', device: 'narrow', locale,
          selector: '.react-flow', eagerImages: 30,
        });
        await captureElement({
          resource: 'solve-summary', device: 'narrow', locale,
          selector: '.oni-mobile-balance-strip', eagerImages: 20,
        });
        await mobileSolveDriver.dispatchEvent('click');
        await page.getByRole('button', { name: locale === 'en' ? 'Configure' : '配置', exact: true }).click();
        await captureElement({
          resource: 'solve-driver-panel', device: 'narrow', locale,
          selector: 'aside.oni-detail-panel', eagerImages: 24,
        });
        await page.getByRole('button', { name: locale === 'en' ? 'Done' : '完成', exact: true }).click();
      }
      return { runtimeCss, captures };
    }`,
  ], { raw: true });

  const result = JSON.parse(rawResult);
  const captures = await optimizeImageAssets(result.captures);
  await mkdir(staticUiDirectory, { recursive: true });
  await writeFile(runtimeCssFile, result.runtimeCss, 'utf8');
  await writeVariants(captures);
  process.stdout.write(`Captured ${captures.length} UI states into ${path.relative(projectRoot, staticUiDirectory)} (${themes.length} themes each)\n`);
} finally {
  await runPlaywright(['close']).catch(() => {});
  await server.close();
}
