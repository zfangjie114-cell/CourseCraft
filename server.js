'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {refresh} = require('./scripts/fetch-rules');
const host = '127.0.0.1', port = 8765;
const origin = 'http://' + host + ':' + port;
const files = ['src/calendar.js','src/calendar-view.js','src/workspace.js','src/workspace-view.js','index.html','style.css','src/timetable.js','src/english.js','src/term-view.js','src/saved-plans.js','src/saved-view.js','src/study-memory.js','src/memory-view.js','src/manual-view.js','src/plan-image.js','src/rules.js','src/solver.js','src/sections.js','src/plan-edit.js','src/plan-edit-view.js','src/app.js','src/sections-view.js','src/reviews.js','src/reviews-view.js','data/reviews.js','data/curriculum.js','data/demo.js','data/catalog.js','src/catalog.js','src/catalog-view.js','data/policy.js'];
let pending;
async function respond(req,res) {
  const send = (code, body, type = 'text/plain') => {
    res.writeHead(code, {'Content-Type':type + '; charset=utf-8','Cache-Control':'no-store'});
    res.end(body);
  };
  if (req.headers.host !== host + ':' + port) return send(403,'请使用 ' + origin);
  if (req.url === '/refresh' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      pending ??= refresh().finally(() => {pending = null;});
      return send(200, JSON.stringify(await pending), 'application/json');
    } catch (e) { return send(502,'更新失败，仍使用原快照。' + e.message); }
  }
  const file = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (req.method !== 'GET' || !files.includes(file)) return send(404,'未找到文件');
  try {
    const mime = {'.js':'text/javascript','.html':'text/html','.css':'text/css'}[path.extname(file)];
    send(200,await fs.readFile(path.join(__dirname,file)),mime);
  } catch {send(500,'无法读取文件');}
}
module.exports = respond;
if (require.main===module) {
  const server=http.createServer(respond);
  server.on('error',e=>{console.error(e.message);process.exitCode=1;});
  server.listen(port,host,()=>console.log('CourseCraft  ' + origin + '   按 Ctrl+C 退出'));
}
