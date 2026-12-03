const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default || require('png-to-ico');

async function main() {
  const buffers = ['256', '64', '48', '32', '16'].map((size) =>
    fs.readFileSync(path.join(__dirname, '..', `icon-${size}.png`))
  );
  const ico = await pngToIco(buffers);
  fs.writeFileSync(path.join(__dirname, '..', 'electron', 'icon.ico'), ico);
  console.log('icon.ico written:', ico.length, 'bytes');
}

main().catch((e) => { console.error(e); process.exit(1); });
