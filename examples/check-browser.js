'use strict';
// 可选的离线浏览器回归。需在开发环境安装 Playwright 和 Chromium，或指定 BROWSER_CHANNEL=msedge。
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');

async function main() {
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL});
  try {
    const url=pathToFileURL(path.join(__dirname,'..','index.html')).href;
    const errors=[];
    async function launch() {
      const page=await browser.newPage({offline:true,acceptDownloads:true});
      page.setDefaultTimeout(5000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      return page;
    }
    let p=await launch();
    const click=s=>p.locator(s).click();
    const action=text=>p.locator('#dialogActions').getByRole('button',{name:text,exact:true}).click();
    const nav=tab=>click('nav [data-page="'+tab+'"]');
    const dirty=()=>p.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
    const limits=()=>p.locator('#min,#target,#max').evaluateAll(xs=>xs.map(x=>x.valueAsNumber));
    const download=async selector=>{
      const [event]=await Promise.all([p.waitForEvent('download'),click(selector)]);
      assert.equal(await event.failure(),null);
      return event.path();
    };
    const importData=async data=>{
      await click('#manage');
      await p.locator('#chooseFile').setInputFiles({name:'CourseCraft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
      await p.waitForFunction(title=>document.querySelector('#json').value.includes(title),data.title);
      await action('应用数据');
    };

    assert.equal(await dirty(),false);
    await click('[data-plan="1"]');
    await click('#early');
    assert.equal(await dirty(),false);
    await nav('curriculum');
    await p.locator('#planInput').fill('本学期学分：14–18');
    await click('#applyPlan');
    assert.deepEqual(await limits(),[14,16,18]);
    await click('#reset');
    assert.deepEqual(await limits(),[14,16,18]);
    console.log('PASS 默认学分跟随新规则，切换方案与偏好不误报');

    const data={title:'测试春季学期',track:'化学',studyTerm:'大一下',completed:[],courses:[
      {id:'X',name:'基础课程',category:'通识',credits:14,sections:[{id:'01',slots:[[1,1,2]]}]},
      {id:'Y',name:'补充课程',category:'自主选修',credits:2,sections:[{id:'01',slots:[[2,3,4]]}]}
    ],plan:'本学期学分：16-18'};
    await importData(data);
    assert.equal(await dirty(),false);
    await p.locator('#viewWeek').selectOption('2');
    await p.locator('[data-item]').filter({hasText:'补充课程'}).first().click();
    await click('#dropCourse');
    await action('确认删除');
    assert.equal(await dirty(),false);
    assert.ok(await p.locator('.pending').isVisible());
    assert.ok(await p.locator('#exportCalendar').isDisabled());
    await click('#manualAdd');
    await p.fill('#manualName','后半学期课程');
    await p.fill('#manualWeeks','9—16');
    await p.locator('#manualSlots [aria-label="星期"]').selectOption('3');
    await action('保存并排课');
    assert.ok(!await p.locator('#dialog').isVisible());
    assert.equal(await p.locator('#viewWeek').inputValue(),'9');
    assert.equal(await p.locator('#confirmSelection').isDisabled(),false);
    assert.ok((await p.locator('#scheduleCard').innerText()).includes('后半学期课程'));
    await click('#switchStatus button');
    assert.equal(await p.locator('#viewWeek').inputValue(),'2');
    assert.ok(await p.locator('.pending').isVisible());
    await p.reload();
    assert.ok(await p.locator('.pending').isVisible());
    await click('#redoEdit');
    assert.equal(await p.locator('#viewWeek').inputValue(),'9');
    assert.match(await p.locator('#scheduleCard').innerText(),/后半学期课程/);
    await click('#undoEdit');
    assert.equal(await p.locator('#viewWeek').inputValue(),'2');
    await download('#savePlan');
    assert.equal(await dirty(),false);
    console.log('PASS 删除、手动补齐草稿、跳转到有效周、撤销与备份');

    await nav('memory');
    await click('[data-term="大二上"]');
    await click('#startSemester');
    await action('继续');
    assert.equal(await dirty(),false);
    await click('#manualCatalog');
    await p.fill('#manualName','低于下限的候选');
    await p.locator('#manualMode').selectOption('mooc');
    await action('加入候选并排课');
    assert.equal(await dirty(),false);
    await click('#switchStatus button');
    assert.equal(await dirty(),false);
    await click('#manualAdd');
    await p.fill('#manualName','锁定的慕课');
    await p.locator('#manualMode').selectOption('mooc');
    await action('保存并排课');
    await click('#setBusy');
    await click('[data-key="2,5"]');
    await action('应用并排课');
    assert.equal(await dirty(),false);
    await click('#manage');
    await action('大二上示例');
    await Promise.all([p.waitForEvent('download'),action('下载 JSON')]);
    await click('#close');
    assert.equal(await dirty(),false);
    await p.reload();
    assert.match(await p.locator('#draftStatus').innerText(),/已恢复/);
    assert.equal(await p.locator('#busyCount').innerText(),'1 节');
    assert.equal(await p.locator('#savePlan').innerText(),'备份候选');
    const file=await download('#savePlan');
    assert.equal(await dirty(),false);
    await p.reload();
    assert.equal(await dirty(),false);
    await click('#manage');
    await p.locator('#chooseFile').setInputFiles(file);
    await p.waitForFunction(()=>document.querySelector('#json').value.includes('锁定的慕课'));
    await action('应用数据');
    assert.equal(await dirty(),false);
    assert.equal(await p.locator('#studyTerm').inputValue(),'大二上');
    assert.match(await p.locator('#choices').innerText(),/锁定 1 门/);
    assert.equal(await p.locator('#busyCount').innerText(),'1 节');
    console.log('PASS 空学期、撤销、无解时自动保存和文件备份还原');

    await nav('memory');
    await click('[data-term="大一上"]');
    await click('#importTerm');
    await p.fill('#pasteSchedule','课号,状态\n04834040,已通过');
    await action('确认导入');
    assert.equal(await dirty(),false);
    await nav('curriculum');
    await p.locator('#major').selectOption('化学（人工智能方向）');
    assert.equal(await p.locator('#major').inputValue(),'化学（人工智能方向）');
    const core=()=>p.locator('progress[aria-label="专业核心预计进度"]').getAttribute('value');
    assert.equal(await core(),'3');
    await p.locator('#major').selectOption('化学');
    assert.equal(await core(),'0');
    assert.equal(await dirty(),false);
    console.log('PASS 只改历史不误报，转入转出重新核验专业核心学分');

    await p.reload();
    await click('#manage');
    await action('大一上示例');
    await action('应用数据');
    await click('#setBusy');
    await click('[data-key="7,12"]');
    await action('应用并排课');
    assert.equal(await dirty(),false);
    await download('#export');
    assert.equal(await dirty(),false);
    await p.locator('#studyTerm').selectOption('大一下');
    await click('#confirmSelection');
    await action('确认记入');
    assert.equal(await dirty(),false);
    await p.reload();
    assert.equal(await dirty(),false);
    assert.match(await p.locator('#memoryState').innerText(),/已记入/);
    assert.ok(await p.locator('#undoEdit').isDisabled());
    assert.equal(await p.evaluate(()=>localStorage.getItem(Workspace.key)),null);
    console.log('PASS 确认选课后清除工作区，重载恢复已确认课表');

    p=await launch();
    await p.evaluate(()=>{
      const save=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value) {
        if(key===Workspace.key) throw new DOMException('模拟存储空间不足','QuotaExceededError');
        return save.call(this,key,value);
      };
    });
    await click('#setBusy');
    await click('[data-key="7,12"]');
    await action('应用并排课');
    assert.match(await p.locator('#draftStatus').innerText(),/保存失败/);
    assert.equal(await dirty(),true);
    await download('#export');
    assert.equal(await dirty(),true);
    await click('#manage');
    await action('大二上示例');
    await Promise.all([p.waitForEvent('download'),action('下载 JSON')]);
    await click('#close');
    assert.equal(await dirty(),true);
    const pop=p.waitForEvent('dialog');
    const reload=p.reload({timeout:5000}).catch(()=>null);
    const dialog=await pop;
    assert.equal(dialog.type(),'beforeunload');
    await dialog.dismiss();
    await reload;
    await download('#savePlan');
    assert.equal(await dirty(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS 存储失败时真实刷新拦截，CSV 与其他示例不会解除离开保护，备份后可离开');
  } finally {
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
