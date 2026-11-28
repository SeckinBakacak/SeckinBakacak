// Sunucusuz, tek dosyalık (çevrimdışı) bir sürüm üretir: dist/nebula-avcilari.html
const fs = require('fs');
const path = require('path');
const R = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(R, p), 'utf8');
let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + read('public/style.css') + '\n</style>');
html = html.replace('<script src="/shared/sim.js"></script>', () => '<script>window.NEBULA_OFFLINE_ONLY = true;</script>\n<script>\n' + read('shared/sim.js') + '\n</script>');
html = html.replace('<script src="client.js"></script>', () => '<script>\n' + read('public/client.js') + '\n</script>');
fs.mkdirSync(path.join(R, 'dist'), { recursive: true });
fs.writeFileSync(path.join(R, 'dist/nebula-avcilari.html'), html);
console.log('Oluşturuldu: dist/nebula-avcilari.html (' + html.length + ' bayt)');
