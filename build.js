// Builds index.html: the page shell with three.js and the game code inlined, so it is one offline file.
const fs = require('fs'), p = f => require('path').join(__dirname, f);
const out = fs.readFileSync(p('src/shell.html'), 'utf8')
  .split('/*THREE*/').join(fs.readFileSync(p('vendor/three.min.js'), 'utf8'))
  .split('/*GAME*/').join(fs.readFileSync(p('src/game.js'), 'utf8'));
fs.writeFileSync(p('index.html'), out);
console.log('built index.html', Math.round(out.length / 1024) + ' KB');
