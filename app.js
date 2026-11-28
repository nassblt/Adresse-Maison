(() => {
const B = window.__API_BASE__;
const API = (B && !B.startsWith('__')) ? B : 'http://localhost:8000';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let files = [], communes = [], map, layer, markers = [];

function dialog(t){ $('#dialogText').textContent = t; $('#dialog').hidden = false; }
$('#dialogOk').onclick = () => $('#dialog').hidden = true;

// ---- carte
map = L.map('map', {scrollWheelZoom:false}).setView([46.6, 2.4], 5);
L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', {maxZoom:19, attribution:'© IGN – Géoplateforme'}).addTo(map);
layer = L.layerGroup().addTo(map);

// ---- fichiers
function addFiles(list){
  for (const f of list) if (f.type.startsWith('image/') && files.length < 15) files.push(f);
  renderThumbs();
}
function renderThumbs(){
  $('#thumbs').innerHTML = '';
  files.forEach((f, i) => {
    const d = document.createElement('div'); d.className = 'thumb';
    const img = document.createElement('img'); img.src = URL.createObjectURL(f); img.alt = f.name;
    const x = document.createElement('button'); x.textContent = '×'; x.title = 'Retirer';
    x.onclick = e => { e.preventDefault(); files.splice(i, 1); renderThumbs(); };
    d.append(img, x); $('#thumbs').append(d);
  });
  $('#go').disabled = !files.length;
}
const drop = $('#drop');
$('#files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
['dragenter','dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave','drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
document.addEventListener('paste', e => addFiles([...e.clipboardData.items].filter(i => i.kind === 'file').map(i => i.getAsFile())));

// ---- autocomplétion ville
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-']/g, ' ').trim();
fetch('communes.json').then(r => r.json()).then(d => communes = d.map(c => ({n:c[0], code:c[1], dep:c[2], cp:c[3], pop:c[4], k:norm(c[0])})));
const inp = $('#commune'), ul = $('#acList'); let acSel = -1;
inp.addEventListener('input', () => {
  const q = norm(inp.value); acSel = -1;
  if (q.length < 2) { ul.hidden = true; return; }
  const isCp = /^\d/.test(q);
  const r = communes.filter(c => isCp ? (c.cp || []).some(p => p.startsWith(q)) : c.k.startsWith(q)).sort((a, b) => b.pop - a.pop).slice(0, 8);
  ul.innerHTML = r.map(c => `<li data-v="${esc(c.n)}">${esc(c.n)}<small>${esc((c.cp || [])[0] || c.dep)}</small></li>`).join('');
  ul.hidden = !r.length;
});
ul.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { inp.value = li.dataset.v; ul.hidden = true; } });
inp.addEventListener('keydown', e => {
  const lis = [...ul.querySelectorAll('li')]; if (ul.hidden || !lis.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); acSel = (acSel + (e.key === 'ArrowDown' ? 1 : -1) + lis.length) % lis.length; lis.forEach((l, i) => l.classList.toggle('on', i === acSel)); }
  if (e.key === 'Enter' && acSel >= 0) { e.preventDefault(); inp.value = lis[acSel].dataset.v; ul.hidden = true; }
  if (e.key === 'Escape') ul.hidden = true;
});
inp.addEventListener('blur', () => setTimeout(() => ul.hidden = true, 100));

// ---- recherche
let polling = null;
$('#go').onclick = async () => {
  if (!files.length) return;
  $('#go').disabled = true; $('#go').textContent = 'Recherche en cours…';
  $('#progressBlock').hidden = false; $('#listingBlock').hidden = true;
  $('#cands').innerHTML = ''; layer.clearLayers();
  $('#verdict').className = 'verdict empty'; $('#verdict').innerHTML = '<p>Analyse de l\'annonce en cours. Comptez 30 à 90 secondes.</p>';
  const fd = new FormData(); files.forEach(f => fd.append('files', f)); fd.append('commune', inp.value.trim());
  try {
    const r = await fetch(API + '/api/jobs', {method:'POST', body:fd});
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Erreur serveur');
    const {id} = await r.json();
    poll(id);
  } catch (e) { finish(); dialog('Impossible de lancer la recherche : ' + e.message); }
};
function finish(){ $('#go').disabled = !files.length; $('#go').textContent = 'Lancer la recherche'; }
async function poll(id){
  try {
    const j = await (await fetch(API + '/api/jobs/' + id)).json();
    renderSteps(j.steps); if (j.listing) renderListing(j.listing, j.commune);
    if (j.status === 'running') { polling = setTimeout(() => poll(id), 1000); return; }
    finish();
    if (j.status === 'error') { $('#verdict').className = 'verdict none'; $('#verdict').innerHTML = `<p class="k">Échec</p><p>${esc(j.error)}</p>`; return; }
    renderResult(j.result, j.commune);
  } catch (e) { polling = setTimeout(() => poll(id), 2000); }
}
function renderSteps(steps){
  $('#steps').innerHTML = steps.map(s => `<li class="${s.state}"><span class="dot"></span><span>${esc(s.label)}</span>${s.detail ? `<small>${esc(s.detail)}</small>` : ''}</li>`).join('');
}
const LBL = {type:'Type', ville:'Ville', code_postal:'Code postal', quartier:'Quartier', surface:'Surface (m²)', pieces:'Pièces', chambres:'Chambres', etage:'Étage', nb_etages_immeuble:'Étages immeuble', terrain:'Terrain (m²)', dpe_conso:'DPE énergie (kWh/m²/an)', dpe_ges:'GES (kg CO₂/m²/an)', dpe_classe:'Classe DPE', ges_classe:'Classe GES', dpe_date:'Date DPE', annee_construction:'Construction', prix:'Prix (€)', charges:'Charges', ascenseur:'Ascenseur', piscine:'Piscine', vue:'Vue', indices_localisation:'Indices de lieu', description_visuelle:'Extérieur'};
function fmt(v){ if (v === true) return 'oui'; if (v === false) return 'non'; if (Array.isArray(v)) return v.join(', '); return v; }
function renderListing(Ls, c){
  const rows = Object.entries(LBL).filter(([k]) => Ls[k] !== null && Ls[k] !== undefined && Ls[k] !== '' && !(Array.isArray(Ls[k]) && !Ls[k].length));
  if (c) rows.unshift(['_c', 'Commune retenue']);
  $('#listing').innerHTML = rows.map(([k, l]) => `<dt>${l}</dt><dd>${esc(k === '_c' ? `${c.nom} (${c.code})` : fmt(Ls[k]))}</dd>`).join('');
  $('#listingBlock').hidden = false;
}
function links(c){
  const ll = `${c.lat},${c.lon}`, q = encodeURIComponent(c.adresse);
  const a = [[`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll}`, 'Street View'], [`https://www.google.com/maps/search/?api=1&query=${q}`, 'Google Maps'],
    [`https://www.geoportail.gouv.fr/carte?c=${c.lon},${c.lat}&z=19&l0=ORTHOIMAGERY.ORTHOPHOTOS::GEOPORTAIL:OGC:WMTS(1)&l1=CADASTRALPARCELS.PARCELLAIRE_EXPRESS::GEOPORTAIL:OGC:WMTS(0.8)&permalink=yes`, 'Cadastre'],
    [`https://explore.data.gouv.fr/fr/immobilier?onglet=carte&filtre=tous&lat=${c.lat}&lng=${c.lon}&zoom=18`, 'Ventes DVF']];
  const n = c.dpe && (c.dpe.numero_dpe || c.dpe.n_dpe);
  if (n) a.push([`https://observatoire-dpe-audit.ademe.fr/afficher-dpe/${n}`, 'Fiche DPE']);
  return a.map(([u, t]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join('');
}
function renderResult(res, commune){
  const v = res.verdict, cs = res.candidates;
  const el = $('#verdict'); el.className = 'verdict ' + v.kind;
  const k = {exact:'Adresse identifiée', zone:'Zone probable', none:'Aucune correspondance fiable'}[v.kind];
  el.innerHTML = `<p class="k">${k}${v.conf ? ` · confiance ${v.conf} %` : ''}</p><h1>${esc(v.title)}</h1><p>${esc(v.text)}</p>` + (v.kind === 'exact' && cs[0] ? `<div class="links">${links(cs[0])}</div>` : '');
  layer.clearLayers(); markers = [];
  if (v.lat) {
    if (v.kind === 'zone') L.circle([v.lat, v.lon], {radius:v.radius, color:'#9a5b13', weight:2, fillOpacity:.08}).addTo(layer);
    else L.circle([v.lat, v.lon], {radius:25, color:'#1f5f55', weight:2, fillOpacity:.2}).addTo(layer);
  }
  cs.forEach((c, i) => { if (c.lat) markers[i] = L.circleMarker([c.lat, c.lon], {radius: i ? 6 : 9, color:'#fff', weight:2, fillColor: i ? '#6b645a' : '#1f5f55', fillOpacity:1}).bindTooltip(`${i + 1}. ${c.adresse} (${c.conf} %)`).addTo(layer); });
  const pts = cs.filter(c => c.lat).slice(0, 8).map(c => [c.lat, c.lon]);
  if (v.kind === 'zone' && v.lat) map.fitBounds(L.latLng(v.lat, v.lon).toBounds(v.radius * 2.4));
  else if (v.kind === 'exact') map.setView([v.lat, v.lon], 18);
  else if (pts.length) map.fitBounds(pts, {padding:[30, 30], maxZoom:17});
  $('#cands').innerHTML = cs.length ? cs.map((c, i) => {
    const cl = c.conf >= 75 ? '' : c.conf >= 50 ? 'mid' : 'low';
    return `<article class="cand" data-i="${i}"><div class="cand-h"><span class="rank">${i + 1}</span><strong>${esc(c.adresse)}${c.floor != null ? ` · étage ${esc(c.floor)}` : ''}</strong><span class="conf ${cl}">${c.conf} %</span></div>
    <div class="bar"><i style="width:${c.conf}%"></i></div>
    <ul class="ev">${c.evidence.map(e => `<li class="${e.ok ? 'ok' : 'ko'}">${e.src ? `<b>${esc(e.src)}</b>` : ''}${esc(e.t)}</li>`).join('')}</ul>
    ${c.lat ? `<div class="links">${links(c)}</div>` : ''}</article>`;
  }).join('') : '';
  document.querySelectorAll('.cand').forEach(a => a.onclick = e => {
    if (e.target.closest('a')) return; const c = cs[+a.dataset.i];
    document.querySelectorAll('.cand').forEach(x => x.classList.toggle('sel', x === a));
    if (c.lat) { map.setView([c.lat, c.lon], 18); markers[+a.dataset.i]?.openTooltip(); }
  });
}
})();
