/* =====================================================================
   Grilles clients · fichier Excel (.xlsx) joint à l'e-mail, à côté du PDF
   Module pur, partagé par la page (bouton « Excel ») et la fonction Edge gt-clients-envoi.
   Le classeur est écrit à la main (XML OOXML) puis zippé par fflate, passé en paramètre :
   aucune dépendance lourde, même rendu dans le navigateur et dans Deno.

   construire(fflate, d) -> Uint8Array
     fflate : { zipSync, strToU8 } (bibliothèque fflate 0.8)
     d      : { client: { nom, config, logo? }, calcul, bases_prec, lundi, releve_le }
              logo = { data: 'data:image/png;base64,…', r: largeur / hauteur } (facultatif)
   Une feuille « Tarifs » : en-tête, barèmes DIREM, une table par section (prix en nombres,
   donc réutilisables dans les calculs du client), conditions, contact.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_CLI_XLSX = api;
})(typeof self !== 'undefined' ? self : this, function (racine) {
  'use strict';
  const CLI = () => (typeof module === 'object' && module.exports ? require('./cli-calcul.js') : racine.GT_CLI);

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const col = i => String.fromCharCode(65 + i); // 9 colonnes au plus (grille par lots)
  const NOMS = { PGNRD: 'GNR', PGOD: 'gazole routier', PFODD: 'fioul domestique' };

  /* styles (index de cellXfs) */
  const X = { titre: 1, section: 2, entete: 3, palier: 4, gnr: 5, fod: 6, gazole: 7, note: 8, bareme: 9, demande: 10, gras: 11, sous: 12, gnr_plus: 13,
    // grilles par lots : prix au litre, 5 décimales
    bareme_l: 14, l_gnr: 15, l_fod: 16, l_gazole: 17, l_gnr_plus: 18, ajust: 19, nombre: 20 };
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="6"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€ HT / m³&quot;"/>
<numFmt numFmtId="166" formatCode="0.00000\\ &quot;€ HT / l&quot;"/><numFmt numFmtId="167" formatCode="0.00000\\ &quot;€&quot;"/><numFmt numFmtId="168" formatCode="+0.000\\ &quot;€&quot;;\\-0.000\\ &quot;€&quot;;0.000\\ &quot;€&quot;"/><numFmt numFmtId="169" formatCode="#,##0"/></numFmts>
<fonts count="7">
<font><sz val="11"/><color rgb="FF1D2226"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="16"/><color rgb="FF073D27"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF073D27"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF1D2226"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="9"/><color rgb="FF5B636A"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FF1F704F"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF073D27"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD5E7DC"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFBE3CC"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF6D4D4"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFBF0C8"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE9DCCF"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFDEDCD5"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="21">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="165" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="4" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="166" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="167" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="167" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="167" fontId="4" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="167" fontId="4" fillId="7" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="168" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="169" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function construire(fflate, d) {
    const C = CLI();
    const { semaine, annee } = C.semaineIso(d.lundi);
    const P = C.periode(d.lundi);
    const cfg = d.client.config || {};
    const lots = d.calcul.type === 'lots';
    // grille journalière (lot 4) : tarifs d'un jour, sur le prix de base saisi le matin (pas de barème DIREM)
    const jour = d.jour ? String(d.jour).slice(0, 10) : null;
    const lib = jour ? 'Prix de base' : 'Barème DIREM';
    const nomFeuille = jour ? `Tarifs ${C.dateFr(jour).slice(0, 5).replace('/', '-')}` : `Tarifs S${String(semaine).padStart(2, '0')}`;
    // par lots : Lot, Désignation, Ville, Qté min., Qté max., Barème HT/l, Majoration ou remise, Prix net HT/l, Délai
    const nbCol = lots ? 9 : 1 + Math.max(1, ...d.calcul.sections.map(s => s.colonnes.length));
    const lignes = []; // [{ cellules: [{ v, s, n }], h }]
    const fusions = [];
    const ajoute = (cellules, h) => { lignes.push({ cellules, h }); return lignes.length; };
    const texte = (v, s) => ({ v, s });
    const nombre = (v, s) => ({ v, s, n: true });

    const r1 = ajoute([texte(cfg.titre || `Tarifs ${d.client.nom}`, X.titre)], 26);
    fusions.push(`A${r1}:${col(nbCol - 1)}${r1}`);
    ajoute([texte(`Hympyr Energies · offre réservée à ${d.client.nom}`, X.sous)]);
    ajoute([texte(jour ? `Tarifs valables le ${C.jourFr(jour)}` : `Tarifs valables semaine ${semaine} ${annee} : du lundi ${C.dateFr(P.debut)} au vendredi ${C.dateFr(P.fin)}`, X.gras)]);
    ajoute([]);
    const voirBase = C.baseVisible(cfg, jour), utilisees = voirBase ? C.basesUtilisees(d.calcul) : [], dec = lots ? 5 : 2;
    const enUnite = v => v === null || v === undefined ? null : lots ? C.arr(v / 1000, 5) : v;
    utilisees.forEach(b => {
      const v = enUnite(d.calcul.bases[b]), avant = d.bases_prec ? enUnite(d.bases_prec[b]) : null;
      const ecart = v !== null && avant !== null && avant !== undefined ? C.arr(v - avant, dec) : null;
      ajoute([texte(`${lib} ${NOMS[b]} HT`, X.palier), v === null ? texte('—', X.note) : nombre(v, lots ? X.bareme_l : X.bareme),
        ecart === null ? texte('', 0) : texte(ecart === 0 ? 'inchangé' : `${C.signe(ecart, dec)} € vs ${jour ? 'prix précédent' : 'semaine précédente'}`, X.note)]);
    });
    if (voirBase) ajoute([texte(jour ? `Prix de base fixés par Hympyr Energies le ${C.dateFr(jour)}.` : `Barème publié par le ministère le lundi ${C.dateFr(d.lundi)}${d.releve_le ? ` (prix moyens du vendredi ${C.dateFr(d.releve_le)})` : ''}.`, X.note)]);
    ajoute([texte(lots ? `Prix en euros hors taxes par litre, livrés : prix net = ${jour ? 'prix de base HT du jour' : 'barème DIREM HT de la semaine'} + majoration ou remise.` : 'Prix en euros hors taxes par m³ (1 000 litres), livrés.', X.note)]);

    if (lots) {
      ajoute([]);
      ajoute(['Lot', 'Désignation', 'Ville', 'Qté min. annuelle (L)', 'Qté max. annuelle (L)', `${lib} HT / l`, 'Majoration ou remise', 'Prix net HT / l', 'Délai'].map(t => texte(t, X.entete)), 20);
      d.calcul.lots.forEach(l => ajoute([texte(`Lot n° ${l.lot}`, X.palier), texte(l.designation, 0), texte(l.ville, X.gras), nombre(l.qmin, X.nombre), nombre(l.qmax, X.nombre),
        l.bareme_ht_l === null ? texte('—', X.demande) : nombre(l.bareme_ht_l, X.bareme_l), nombre(l.ajust, X.ajust),
        l.net_ht_l === null ? texte('—', X.demande) : nombre(l.net_ht_l, X['l_' + l.produit] || X.l_gnr), texte(l.delai, 0)]));
    }

    d.calcul.sections.forEach(s => {
      ajoute([]);
      const rs = ajoute([texte(s.titre + (s.sous_titre ? ` · ${s.sous_titre}` : ''), X.section), ...Array.from({ length: nbCol - 1 }, () => texte('', X.section))], 20);
      fusions.push(`A${rs}:${col(nbCol - 1)}${rs}`);
      ajoute([texte('Quantité livrée', X.entete), ...s.colonnes.map(k => texte(`${k.libelle} (€ HT / m³)`, X.entete))]);
      s.lignes.forEach(l => ajoute([texte(l.palier, X.palier), ...s.colonnes.map(k => {
        const v = l.prix[k.id];
        return v === null || v === undefined ? texte('Sur demande', X.demande) : nombre(v, X[k.produit] || X.gnr);
      })]));
    });

    const mentions = C.mentions(cfg);
    if (mentions.length) { ajoute([]); ajoute([texte('Conditions', X.gras)]); mentions.forEach(m => ajoute([texte('• ' + m, 0)])); }
    ajoute([]);
    ajoute([texte('Commandes et cotations : appro@hympyr.fr · 05 61 70 03 27', X.sous)]);
    ajoute([texte(jour ? (voirBase ? 'Prix de base fixés chaque matin par Hympyr Energies.' : 'Prix révisés chaque jour ouvré.') : 'Source du barème : ministère de la Transition écologique (DGEC).', X.note)]);

    const rows = lignes.map((l, i) => {
      const r = i + 1;
      const cs = l.cellules.map((c, j) => {
        const ref = `${col(j)}${r}`, s = c.s ? ` s="${c.s}"` : '';
        if (c.n) return `<c r="${ref}"${s}><v>${+c.v}</v></c>`;
        return c.v === '' ? `<c r="${ref}"${s}/>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
      }).join('');
      return `<row r="${r}"${l.h ? ` ht="${l.h}" customHeight="1"` : ''}>${cs}</row>`;
    }).join('');
    const LARG_LOTS = [34, 62, 24, 14, 14, 20, 16, 18, 14];
    const largeurs = Array.from({ length: Math.max(nbCol, 3) }, (_, j) => `<col min="${j + 1}" max="${j + 1}" width="${lots ? LARG_LOTS[j] : j === 0 ? 34 : 24}" customWidth="1"/>`).join('');
    const logo = d.client.logo && /^data:image\/png;base64,/.test(d.client.logo.data || '') ? d.client.logo : null;

    const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/><cols>${largeurs}</cols><sheetData>${rows}</sheetData>
${fusions.length ? `<mergeCells count="${fusions.length}">${fusions.map(f => `<mergeCell ref="${f}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>${logo ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;

    const f = fflate.strToU8;
    const fichiers = {
      '[Content_Types].xml': f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`),
      '_rels/.rels': f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`),
      'docProps/core.xml': f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${esc(jour ? `Tarifs ${d.client.nom} du ${C.dateFr(jour)}` : `Tarifs ${d.client.nom} semaine ${semaine} ${annee}`)}</dc:title><dc:creator>Hympyr Energies</dc:creator>
</cp:coreProperties>`),
      'xl/workbook.xml': f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${nomFeuille}" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${nomFeuille}'!$A$1:$${col(Math.max(nbCol, 3) - 1)}$${lignes.length}</definedName></definedNames>
</workbook>`),
      'xl/_rels/workbook.xml.rels': f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
      'xl/styles.xml': f(STYLES),
      'xl/worksheets/sheet1.xml': f(feuille)
    };
    if (logo) {
      // logo du client en haut à droite, dans la zone d'impression : 48 px de haut, 165 px de large au plus (1 px = 9 525 EMU)
      const r = +logo.r || 3, w = Math.round(Math.min(48 * r, 165)), h = Math.round(w / r);
      fichiers['xl/worksheets/_rels/sheet1.xml.rels'] = f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
      fichiers['xl/drawings/_rels/drawing1.xml.rels'] = f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>`);
      fichiers['xl/drawings/drawing1.xml'] = f(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor><xdr:from><xdr:col>${Math.max(nbCol, 3) - 1}</xdr:col><xdr:colOff>${Math.max(0, 172 - w) * 9525}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
<xdr:ext cx="${w * 9525}" cy="${h * 9525}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo ${esc(d.client.nom)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>
</xdr:wsDr>`);
      fichiers['xl/media/logo.png'] = base64EnOctets(logo.data.slice(logo.data.indexOf(',') + 1));
    }
    return fflate.zipSync(fichiers, { level: 6 });
  }

  function base64EnOctets(b64) {
    const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const o = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
    return o;
  }

  const nomFichierXlsx = (g, lundi, jour = null) => CLI().nomFichier(g, lundi, jour).replace(/\.pdf$/, '.xlsx');
  const nomFichierCsv = (g, lundi, jour = null) => CLI().nomFichier(g, lundi, jour).replace(/\.pdf$/, '.csv');

  /** CSV « à plat » pour import (Excel FR, ERP) : point-virgule, virgule décimale, UTF-8 avec BOM, une ligne par prix. -> string */
  function construireCsv(d) {
    const C = CLI(), { semaine, annee } = C.semaineIso(d.lundi), jour = d.jour ? String(d.jour).slice(0, 10) : null;
    const P = jour ? { debut: jour, fin: jour } : C.periode(d.lundi), lib = jour ? 'Prix de base' : 'Barème DIREM';
    const quand = jour ? C.dateFr(jour) : `S${String(semaine).padStart(2, '0')} ${annee}`, colQuand = jour ? 'Jour' : 'Semaine';
    const champ = v => { const t = String(v ?? ''); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const nombre = v => v === null || v === undefined ? '' : C.arr(+v, 2).toFixed(2).replace('.', ',');
    if (d.calcul.type === 'lots') {
      const n5 = v => v === null || v === undefined ? '' : C.arr(+v, 5).toFixed(5).replace('.', ',');
      const L = [['Client', colQuand, 'Du', 'Au', 'Lot', 'Désignation', 'Ville', 'Qté min. annuelle (L)', 'Qté max. annuelle (L)', 'Produit', 'Barème de référence', `${lib} HT (€/l)`, 'Majoration ou remise (€/l)', 'Prix net HT (€/l)', 'Délai', 'Remarque']];
      d.calcul.lots.forEach(l => L.push([d.client.nom, quand, C.dateFr(P.debut), C.dateFr(P.fin), l.lot, l.designation, l.ville,
        l.qmin, l.qmax, (C.PRODUIT[l.produit] || {}).nom || l.produit, `${lib} ${NOMS[l.base]}`, n5(l.bareme_ht_l), C.arr(+l.ajust, 3).toFixed(3).replace('.', ','), n5(l.net_ht_l), l.delai, '']));
      C.mentions(d.client.config).forEach(m => L.push([d.client.nom, '', '', '', 'Conditions', '', '', '', '', '', '', '', '', '', '', m]));
      return '\uFEFF' + L.map(l => l.map(champ).join(';')).join('\r\n') + '\r\n';
    }
    // journalière sans « Afficher le prix de base » : pas de colonnes de référence ni de prix de base
    const voirBase = C.baseVisible(d.client.config, jour), ref = r => voirBase ? r : [];
    const lignes = [['Client', colQuand, 'Du', 'Au', 'Section', 'Livraison', 'Quantité livrée', 'Produit', ...ref(['Barème de référence', `${lib} HT (€/m³)`]), 'Prix HT (€/m³)', 'Remarque']];
    d.calcul.sections.forEach(s => s.lignes.forEach(l => s.colonnes.forEach(k => {
      const v = l.prix[k.id];
      lignes.push([d.client.nom, quand, C.dateFr(P.debut), C.dateFr(P.fin), s.titre, s.sous_titre || '', l.palier, k.libelle,
        ...ref([`${lib} ${NOMS[k.base]}`, nombre(d.calcul.bases[k.base])]), nombre(v), v === null || v === undefined ? 'Sur demande' : '']);
    })));
    C.mentions(d.client.config).forEach(m => lignes.push([d.client.nom, '', '', '', 'Conditions', '', '', '', ...ref(['', '']), '', m]));
    return '\uFEFF' + lignes.map(l => l.map(champ).join(';')).join('\r\n') + '\r\n';
  }

  return { construire, nomFichierXlsx, construireCsv, nomFichierCsv };
});
