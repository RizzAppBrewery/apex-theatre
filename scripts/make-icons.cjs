// Renders the original Apex Theater emblem (SVG) to every PWA and Android icon/splash size.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const emblem = (fg = 1, bg = true, round = false) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="g" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="#1c2a36"/><stop offset="1" stop-color="#0b0f14"/></radialGradient>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5dffa0"/><stop offset="1" stop-color="#1fbf5c"/></linearGradient>
  </defs>
  ${bg ? (round ? '<circle cx="256" cy="256" r="256" fill="url(#g)"/>' : '<rect width="512" height="512" fill="url(#g)"/>') : ''}
  <g transform="translate(256 262) scale(${fg}) translate(-256 -262)">
    <circle cx="256" cy="262" r="150" fill="none" stroke="#4adede" stroke-opacity="0.35" stroke-width="6"/>
    <path d="M256 92 L392 372 L330 372 L256 212 L182 372 L120 372 Z" fill="url(#s)"/>
    <path d="M206 318 L306 318 L292 348 L220 348 Z" fill="#dfe8ee"/>
    <g stroke="#dfe8ee" stroke-width="8" stroke-linecap="round">
      <line x1="256" y1="96" x2="256" y2="60"/><line x1="256" y1="464" x2="256" y2="420"/>
      <line x1="90" y1="262" x2="54" y2="262"/><line x1="458" y1="262" x2="422" y2="262"/>
    </g>
  </g>
</svg>`;

const splash = (w, h) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect width="${w}" height="${h}" fill="#0b0f14"/>
  <g transform="translate(${w / 2 - Math.min(w, h) * 0.18} ${h / 2 - Math.min(w, h) * 0.18}) scale(${(Math.min(w, h) * 0.36) / 512})">${emblem(1, false).replace(/<\/?svg[^>]*>/g, '')}</g>
</svg>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const render = async (svg, size, out) => {
    const [w, h] = Array.isArray(size) ? size : [size, size];
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('width="512" height="512"', `width="${w}" height="${h}"`)}</body></html>`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await p.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  };
  await render(emblem(1), 192, 'public/icons/icon-192.png');
  await render(emblem(1), 512, 'public/icons/icon-512.png');
  await render(emblem(0.72), 512, 'public/icons/icon-maskable-512.png');
  const res = 'android/app/src/main/res';
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    await render(emblem(1), Math.round(48 * k), `${res}/mipmap-${d}/ic_launcher.png`);
    await render(emblem(1, true, true), Math.round(48 * k), `${res}/mipmap-${d}/ic_launcher_round.png`);
    await render(emblem(0.62, false), Math.round(108 * k), `${res}/mipmap-${d}/ic_launcher_foreground.png`);
  }
  // splash screens (landscape + portrait densities)
  const land = { mdpi: [480, 320], hdpi: [800, 480], xhdpi: [1280, 720], xxhdpi: [1600, 960], xxxhdpi: [1920, 1280] };
  for (const [d, [w, h]] of Object.entries(land)) {
    await render(splash(w, h), [w, h], `${res}/drawable-land-${d}/splash.png`);
    await render(splash(h, w), [h, w], `${res}/drawable-port-${d}/splash.png`);
  }
  await render(splash(480, 320), [480, 320], `${res}/drawable/splash.png`);
  await b.close();
  console.log('icons written');
})();
