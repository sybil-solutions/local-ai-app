// The kit: everything an extension's page is written with. An extension imports this file and no other, so the rest
// of the page stays free to change. KIT is the number an extension's manifest names (`"kit": 1`); what is exported
// here keeps working for as long as an extension written for that number can be added.
export const KIT = 1;
export { attrs, data, html } from './html.js';
export { Button, Field, QuietButton, Segmented, TextLink, Toggle } from './components/controls.js';
export { Box, Head, KeyValue, Label, Line, Note, ProgressBar, Row, Scroll, Spacer } from './components/layout.js';
export { ago, count, mins } from './format.js';
