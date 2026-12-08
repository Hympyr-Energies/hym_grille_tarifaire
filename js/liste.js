/* Grille tarifaire · liste déroulante maison (charte Hympyr)
   Le menu natif d'un <select> est dessiné par le système et ne suit pas la charte : ce composant le remplace.
   Bouton au gabarit des champs (.in : rayon 14 px, halo d'accent au focus), menu en verre qui s'ouvre en douceur,
   option choisie marquée d'une coche. Accessible : rôles listbox / option, flèches, Origine / Fin, Échap, Tab.
   Usage : listeDeroulante(hote, { options: [[cle, libelle], …], valeur, etiquette: 'id du libellé', change: cle => … }) */
(function () {
  const CHEV = '<svg class="i dd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const COCHE = '<svg class="i dd-ok" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const echap = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let n = 0;

  window.listeDeroulante = function (hote, { options, valeur, etiquette, change }) {
    const id = 'dd' + (++n);
    let val = options.some(o => String(o[0]) === String(valeur)) ? String(valeur) : String(options[0][0]);
    const lib = k => (options.find(o => String(o[0]) === k) || options[0])[1];
    hote.classList.add('dd');
    hote.innerHTML = `<button type="button" class="in dd-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-l"${etiquette ? ` aria-labelledby="${etiquette} ${id}-v"` : ''}>
        <span class="dd-val" id="${id}-v">${echap(lib(val))}</span>${CHEV}</button>
      <div class="dd-pop glass" id="${id}-l" role="listbox" tabindex="-1"${etiquette ? ` aria-labelledby="${etiquette}"` : ''}>
        ${options.map(([k, l]) => `<button type="button" class="dd-opt" role="option" data-k="${echap(k)}" aria-selected="${String(k) === val}" tabindex="-1"><span>${echap(l)}</span>${COCHE}</button>`).join('')}</div>`;
    const btn = hote.querySelector('.dd-btn'), pop = hote.querySelector('.dd-pop'), opts = [...pop.querySelectorAll('.dd-opt')];

    const ouvert = () => hote.classList.contains('open');
    const focusOpt = i => { const o = opts[(i + opts.length) % opts.length]; o.focus({ preventScroll: true }); o.scrollIntoView({ block: 'nearest' }); };
    const ouvrir = () => {
      if (ouvert()) return;
      hote.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      // le menu s'ouvre vers le haut s'il manque de place en bas
      const r = btn.getBoundingClientRect();
      hote.classList.toggle('haut', window.innerHeight - r.bottom < Math.min(pop.scrollHeight, 320) + 16 && r.top > window.innerHeight - r.bottom);
      focusOpt(opts.findIndex(o => o.dataset.k === val));
      document.addEventListener('pointerdown', dehors, true);
    };
    const fermer = (rendreFocus = true) => {
      if (!ouvert()) return;
      hote.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', dehors, true);
      if (rendreFocus) btn.focus({ preventScroll: true });
    };
    const dehors = e => { if (!hote.contains(e.target)) fermer(false); };
    const choisir = k => {
      fermer();
      if (k === val) return;
      val = k;
      hote.querySelector('.dd-val').textContent = lib(k);
      opts.forEach(o => o.setAttribute('aria-selected', String(o.dataset.k === k)));
      change && change(k);
    };

    btn.addEventListener('click', () => (ouvert() ? fermer() : ouvrir()));
    btn.addEventListener('keydown', e => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); ouvrir(); } });
    opts.forEach(o => o.addEventListener('click', () => choisir(o.dataset.k)));
    pop.addEventListener('keydown', e => {
      const i = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); focusOpt(i + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); focusOpt(i - 1); }
      else if (e.key === 'Home') { e.preventDefault(); focusOpt(0); }
      else if (e.key === 'End') { e.preventDefault(); focusOpt(opts.length - 1); }
      else if (e.key === 'Escape') { e.preventDefault(); fermer(); }
      else if (e.key === 'Tab') fermer(false);
    });
    return { valeur: () => val };
  };
})();
