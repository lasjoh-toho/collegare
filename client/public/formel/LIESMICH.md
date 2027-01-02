# Formel-Erweiterungen für die Folien

`temml-mhchem.min.js`: mhchem für temml (aus `temml/contrib/mhchem`, temml 0.14.0), Apache License 2.0,
Copyright (c) 2011-2015 The MathJax Consortium, (c) 2015-2018 Martin Hensel, angepasst für Temml von Ron Kok.
Die Folien (Bento) laden die Datei erst, wenn eine Formel `\ce` oder `\pu` enthält (`mathExtensions` in
`server/src/routes/bento.ts`). Strukturformeln kommen aus der Pinnwand (`pinnwand/mod/pinnwand/js/formeleditor/struktur.js`).
