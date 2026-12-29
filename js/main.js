import { Game } from './game.js';
import { UI } from './ui/ui.js';
import { Title } from './ui/title.js';
import { City } from './sim/city.js';
import { saves } from './core/store.js';

const boot = document.getElementById('boot'), say = (t) => { boot.querySelector('p').textContent = t; };
const pause = () => new Promise((ok) => setTimeout(ok, 40));

async function main() {
  let game; try { game = new Game(document.getElementById('view')); } catch (e) { console.error(e); say('Townwright needs WebGL, which this browser has turned off. Try enabling hardware acceleration, or another browser.'); boot.classList.add('stuck'); return; }
  const root = document.getElementById('ui'), ui = new UI(game, root); let sample = null;
  const busy = async (t, fn) => { say(t); boot.hidden = false; await pause(); try { await fn(); } catch (e) { console.error(e); game.toast('warn', 'That town could not be opened.'); if (!game.city) throw e; } boot.hidden = true; };
  const enter = (city, slot) => { title.hide(); document.body.classList.add('playing'); game.use(city, { slot }); };
  const title = new Title(game, root, {
    play: (slot) => busy('Opening your town', async () => { const d = await saves.get(slot); enter(City.load(d), slot === 'auto' ? null : slot); }),
    create: (o) => busy('Surveying the land', async () => { enter(City.create(o), null); game.autosave(); }),
    sample: () => busy('Opening the sample town', async () => enter(City.load(sample), null)),
    load: (d) => busy('Opening your town', async () => enter(City.load(d), null)),
  });
  const home = () => busy('Setting the scene', async () => { document.body.classList.remove('playing'); game.use(sample ? City.load(sample) : City.create({ map: 'valley' }), { show: true }); title.sample = !!sample; title.last = null; await title.show(); });
  game.on('title', home); game.on('load', (slot) => title.go.play(slot)); game.on('import', (d) => title.go.load(d));
  try { const r = await fetch(new URL('../assets/sample-city.json', import.meta.url)); if (r.ok) sample = await r.json(); } catch { /* fine without it */ }
  await document.fonts?.load('700 32px Overpass').catch(() => {}); await home(); game.start(); window.townwright = game;
}
main().catch((e) => { console.error(e); say('Something went wrong while starting. Reload the page to try again.'); boot.hidden = false; boot.classList.add('stuck'); });
