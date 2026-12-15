// Loaded only by the bundled iOS copy of index.html. The web build keeps js/main.js.
// @capacitor/core must load first: it adds Capacitor.registerPlugin on top of the native bridge (copied in by scripts/bundle-www.mjs).
import '../vendor/capacitor-core.js';
import { prepareNativeApp, watchSaveLifecycle } from './native.js';

// Safety net: if native prep or the game module fails to start, the title says so and offers a retry
// instead of a Begin button that silently does nothing. (The save restore is not raced: the game must not start
// on an empty save while the Preferences copy is still coming back.)

function showBootError(err) {
  try { console.error('Petalspire failed to start', err); } catch (_) { /* no console */ }
  try { window.__psBootError = String(err && (err.stack || err.message) || err); } catch (_) { /* frozen window */ }
  const btn = document.getElementById('btn-start');
  if (!btn) return;
  btn.textContent = 'Try again';
  const hint = document.querySelector('#title .title-hint');
  if (hint) hint.textContent = 'Your garden didn’t load. Tap to try again.';
  btn.addEventListener('click', () => { try { location.reload(); } catch (_) { /* nothing else to do */ } });
}

try { await prepareNativeApp(); } catch (err) { try { console.warn('native prep failed', err); } catch (_) { /* no console */ } }

let started = false;
try {
  await import('./main.js');
  started = true;
} catch (err) {
  showBootError(err);
}
if (started) { try { watchSaveLifecycle(); } catch (_) { /* save mirror is best effort */ } }
