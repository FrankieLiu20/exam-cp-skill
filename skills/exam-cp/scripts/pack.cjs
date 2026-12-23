#!/usr/bin/env node
// Node 18+. Layout-only mode needs no external packages.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function positive(n, label, zero = false) {
  assert(Number.isFinite(n) && (zero ? n >= 0 : n > 0), 'Invalid ' + label);
  return n;
}
function count(n, label) {
  assert(Number.isSafeInteger(n), 'Expected integer ' + label);
  return positive(n, label);
}

function loadItem(item, dir, seen) {
  const {id, file} = item;
  assert(typeof id === 'string' && id.trim() && !seen.has(id), 'Missing or repeated ID ' + id);
  seen.add(id);
  assert(typeof file === 'string' && /\.png$/i.test(file), id + ' requires a PNG');
  const rel = path.relative(dir, fs.realpathSync(path.resolve(dir, file)));
  assert(!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..', 'PNG outside manifest directory');
  const data = fs.readFileSync(path.join(dir, rel));
  assert(data.length >= 33 && data.subarray(0,8).toString('hex') === '89504e470d0a1a0a'
    && data.toString('ascii', 12, 16) === 'IHDR', 'Bad PNG ' + id);
  const w = count(data.readUInt32BE(16), id), h = count(data.readUInt32BE(20), id);
  return {id, file, ratio:h/w, pixels:w};
}

// Split a consecutive run into k nonempty columns. Maximize the narrowest
// usable width, then favor layouts with fewer very short columns.
function partition(items, k, w, h, gap) {
  const n = items.length;
  assert(n >= k, 'Fewer items than columns. Reduce pages or columns for this section.');
  const dp = Array.from({length:k+1}, () => Array(n+1));
  dp[0][0] = {width:w, loss:0};
  for (let c=1; c<=k; c++) {
    for (let end=c; end<=n-k+c; end++) {
      let ratio = 0;
      for (let start=end-1; start>=c-1; start--) {
        ratio += items[start].ratio;
        const room = h - (end-start-1)*gap;
        if (room <= 0) break;
        const prev = dp[c-1][start];
        if (!prev) continue;
        const width = Math.min(prev.width, room/ratio);
        const loss = prev.loss + (room - w*ratio)**2;
        const best = dp[c][end];
        if (!best || width > best.width || (width === best.width && loss < best.loss))
          dp[c][end] = {width, loss, start};
      }
    }
  }
  const out = [];
  for (let c=k, end=n; c>0; c--) {
    const {start} = dp[c][end];
    out.push(items.slice(start, end));
    end = start;
  }
  return out.reverse();
}

function layout(cfg, dir) {
  const {widthMm:W=297, heightMm:H=210, marginMm:m=6, gutterMm:g=5,
    gapMm:gap=3, columns:C=3, minWidthMm:minimum=0} = cfg;
  count(C, 'columns');
  for (const d of [m,g,gap,minimum]) positive(d,'spacing or minimum width',true);
  const w = positive((positive(W,'width')-2*m-(C-1)*g)/C,'column width');
  const h = positive(positive(H,'height')-2*m,'column height');
  const pages = [], seen = new Set();
  assert(Array.isArray(cfg.sections) && cfg.sections.length, 'Missing sections');
  for (const section of cfg.sections) {
    const items = section.items.map(x => loadItem(x,dir,seen));
    const groups = partition(items, count(section.pages,'pages')*C, w,h,gap);
    for (const [i,col] of groups.entries()) {
      const ci = i % C;
      if (!ci) pages.push([]);
      const ratio = col.reduce((s,x) => s+x.ratio,0);
      const width = Math.min(w,(h-gap*(col.length-1))/ratio);
      assert(width >= minimum, col[0].id + ' column is only ' + width.toFixed(1) +
        ' mm wide. Add space or split a long item.');
      const x = m + ci*(w+g) + (w-width)/2;
      const step = col.length === 1 ? 0 : Math.min(gap*2, (h-width*ratio)/(col.length-1));
      let y = m;
      for (const item of col) {
        const height = width*item.ratio, dpi = Math.round(item.pixels*25.4/width);
        assert(y+height <= H-m+1e-6 && x+width <= W-m+1e-6, 'Out of bounds ' + item.id);
        if (dpi < 300) console.error('Check resolution:',item.id,dpi,'dpi');
        pages.at(-1).push({id:item.id,file:item.file,column:ci+1,x,y,width,height,dpi});
        y += height + step;
      }
    }
  }
  assert.equal(pages.flat().length,seen.size);
  return {widthMm:W,heightMm:H,units:'mm',pages};
}

async function main() {
  const [input,output,flag] = process.argv.slice(2);
  const planOnly = flag === '--plan';
  assert(input && output && (!flag || planOnly) &&
    (planOnly ? /\.json$/i : /\.pptx$/i).test(output),
    'node pack.cjs manifest.json out.pptx  |  node pack.cjs manifest.json out.json --plan');
  const dir = path.dirname(fs.realpathSync(input));
  const plan = layout(JSON.parse(fs.readFileSync(input,'utf8').replace(/^\uFEFF/,'')),dir);
  const audit = planOnly ? output : output.slice(0,-5)+'.layout.json';
  assert(!fs.existsSync(audit) && !fs.existsSync(output),'Output exists. Choose a new name.');
  if (!planOnly) {
    const Pptx = require('pptxgenjs');
    const ppt = new Pptx();
    ppt.defineLayout({name:'PRINT',width:plan.widthMm/25.4,height:plan.heightMm/25.4});
    ppt.layout = 'PRINT';
    ppt.author = 'Exam CP';
    for (const page of plan.pages) {
      const slide = ppt.addSlide();
      slide.background = {color:'FFFFFF'};
      for (const b of page) {
        const data = fs.readFileSync(path.resolve(dir,b.file)).toString('base64');
        slide.addImage({data:'data:image/png;base64,'+data,objectName:b.id,altText:b.id,
          x:b.x/25.4,y:b.y/25.4,w:b.width/25.4,h:b.height/25.4});
      }
      slide.addNotes(page.map(b => 'Column '+b.column+'  '+b.id).join('\n'));
    }
    fs.writeFileSync(output,await ppt.write({outputType:'nodebuffer'}),{flag:'wx'});
  }
  fs.writeFileSync(audit, JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
  console.log(plan.pages.length,'pages,',plan.pages.flat().length,'items, narrowest width',
    Math.min(...plan.pages.flat().map(b=>b.width)).toFixed(1),'mm');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
