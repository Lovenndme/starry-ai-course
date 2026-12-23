const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)]
function gallery(root,getPictures){
  const el=q=>root.querySelector(q)
  let index=0
  const scroller=el('.site-scroll'), shelf=el('#shelf')
  let from=null, displayed
  function rebuild(){
    const pictures=getPictures()
    if(displayed===pictures)return
    displayed=pictures
    shelf.replaceChildren(...pictures.map((art,i)=>{
      const btn=document.createElement('button'),img=new Image(),label=document.createElement('span')
      btn.type='button'
      img.src=art.src
      img.alt=''
      label.textContent=art.name||('画作 '+(i+1))
      btn.append(img,label)
      btn.onclick=()=>show(i)
      return btn
    }))
  }
  function scrollToPart(target,top){
    target.focus({preventScroll:true})
    scroller.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  const down=el('#toShelf')
  down.hidden=false
  const watchHeading=new IntersectionObserver(([entry])=>{
    down.hidden=entry.isIntersecting
  },{root:scroller})
  watchHeading.observe(el('.collection h2'))
  down.onclick=()=>scrollToPart(shelf.firstElementChild,el('.night').offsetHeight)
  el('#toTop').onclick=()=>scrollToPart(el('#visit'),0)

  function show(n){
    const gallery=getPictures()
    index=(n+gallery.length)%gallery.length
    el('#picture').src=gallery[index].src
    el('#picture').alt=gallery[index].name
    el('figcaption').textContent=gallery[index].name+'   ·   '+(index+1)+' / '+gallery.length
    if(el('#gallery').hidden){
      from=root.contains(document.activeElement)?document.activeElement:null
      el('#gallery').hidden=false
      scroller.inert=true
      el('#leave').focus({preventScroll:true})
    }
  }
  function close(){
    if(el('#gallery').hidden)return
    el('#gallery').hidden=true
    scroller.inert=false
    const back=from&&from.isConnected?from:scroller
    back.focus({preventScroll:true})
  }
  el('#visit').onclick=()=>show(0)
  el('#next').onclick=()=>show(index+1)
  el('#prev').onclick=()=>show(index-1)
  el('#leave').onclick=close
  root.addEventListener('keydown',e=>{
    if(el('#gallery').hidden)return
    if(e.key==='ArrowRight')show(index+1)
    if(e.key==='ArrowLeft')show(index-1)
    if(e.key==='Escape'){e.stopPropagation();close()}
  })
  rebuild()
  return {show,close,rebuild}
}
const states=[{title:$('#workTitle').textContent,text:$('#caption').textContent,tone:'',moon:'',shoot:false,images:config.initial,note:'太空画廊'}]
let version=0
const current=()=>states[version]
const album=gallery($('#space'),()=>current().images)
function thumb(container,art){
  const btn=document.createElement('button'),img=new Image()
  btn.type='button'
  img.src=art.src
  img.alt=art.name
  btn.append(img)
  btn.onclick=()=>{
    const n=current().images.indexOf(art)
    if(n<0){notice('这幅画在另一个版本里');return}
    stepTo(2)
    album.show(n)
    if(innerWidth<=1000)$('.canvas').scrollIntoView({block:'center'})
  }
  container.append(btn)
}
config.initial.forEach(art=>thumb($('#thumbs'),art))

let timer
const input=$('#chatText'), chat=$('.chat'), space=$('#space'), canvas=$('.canvas')
function notice(text){
  $('#notice').hidden=false
  $('#notice').textContent=text
  clearTimeout(timer)
  timer=setTimeout(()=>$('#notice').hidden=true,2600)
}
function line(text,me=false){
  const item=document.createElement('div'), content=document.createElement('div')
  item.className='line '+(me?'me':'bot')
  if(!me)item.append($('.bot img').cloneNode(true))
  content.className='bubble'
  content.textContent=text
  item.append(content)
  chat.append(item)
  chat.scrollTop=chat.scrollHeight
}
const radios=(key,value)=>$$('button[data-'+key+']').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset[key]===String(value))))
const finished=new Set()
function paint(){
  const s=current()
  album.close()
  album.rebuild()
  space.className=['work',s.tone,s.moon].join(' ')
  $('#workTitle').textContent=s.title
  $('#websiteName').textContent=s.title
  $('#workTitle').classList.toggle('long',Array.from(s.title).length>8)
  $('#caption').textContent=s.text
  $('.streaks').hidden=!s.shoot
  $('#versions span').textContent='第 '+(version+1)+' 版'
  $('#undo').disabled=version===0
  $('#undo').title=version===0?'暂无可撤销的修改':'撤销上次修改'
  $('#submit .physical-face span').textContent=finished.has(s)?'查看作品':'提交作品'
  const [stars,color]=$$('.suggest button')
  stars.dataset.prompt=s.shoot?'去掉流星':'加几颗流星'
  color.dataset.prompt=s.tone==='pink'?'换回蓝色天空':'换成粉色天空'
  for(const btn of [stars,color])btn.lastChild.textContent=btn.dataset.prompt
}
function update(change,note,response){
  stepTo(2)
  const previous=current()
  if(Object.keys(change).every(k=>previous[k]===change[k])){
    line('已经是这个样子啦。试试说“把月亮放大”。')
    return
  }
  states.push({...previous,...change,note})
  version=states.length-1
  paint()
  space.querySelector('.site-scroll').scrollTop=0
  line(inCharacter(response,change))
  if(innerWidth<=1000)canvas.scrollIntoView({block:'center',behavior:'smooth'})
}
function reply(raw){
  const text=raw.trim()
  if(!text){input.focus();return}
  input.value=''
  line(text,true)
  const change={},notes=[]
  function set(key,value,label){change[key]=value;notes.push(label)}
  const rename=text.match(/(名称|名字|副标题|标题|介绍|简介)(?:改[为成]|换[为成]|叫|写成|是|[:：])\s*[“「"]?(.+?)["”」。，！!]?$/)
  if(rename){
    const title=/^(标题|名称|名字)$/.test(rename[1])
    const limit=title?10:26
    if(Array.from(rename[2]).length>limit){line('这行有些长，试试缩到 '+limit+' 个字以内。');return}
    set(title?'title':'text',rename[2],title?'新标题':'新介绍')
  }else if(/恢复原[样版]|从头来|恢复最初/.test(text)){
    change.tone='';change.moon='';change.shoot=false;change.title=states[0].title;change.text=states[0].text
    notes.push('原来的样式')
  }else{
    if(/粉|桃花/.test(text))set('tone','pink','粉色天空')
    else if(/青|绿|海洋/.test(text))set('tone','sea','青色天空')
    else if(/蓝色|深蓝|蓝天|原来的天空/.test(text))set('tone','','蓝色天空')
    if(/流星/.test(text)){
      const add=!/去掉|删|取消|不要|拿掉|移除|去除|关掉/.test(text)
      set('shoot',add,add?'加上流星':'去掉流星')
    }
    if(/月亮|月球/.test(text)){
      if(/大/.test(text))set('moon','large','放大月亮')
      else if(/小/.test(text))set('moon','small','缩小月亮')
      else if(/恢复|原来/.test(text))set('moon','','还原月亮')
    }
  }
  if(!notes.length){
    line('这个演示里，我能改天空、月亮和文字。试试说“标题改成喵喵的星球”，也可以点下方的按钮。')
    return
  }
  const message=change.title?'画廊现在叫“'+change.title+'”啦！':
    change.text?'自我介绍写好啦。':
    notes.length>1?'都改好啦！':
    'shoot' in change?(change.shoot?'三颗流星划过天空啦！':'流星都飞走啦。'):
    'tone' in change?'换成'+notes[0]+'啦！':
    'moon' in change?'月亮的大小调好啦。':'改好啦！'
  update(change,notes.join('、'),message)
}
$('#chatform').onsubmit=e=>{e.preventDefault();reply(input.value)}
$$('[data-prompt]').forEach(btn=>btn.onclick=()=>reply(btn.dataset.prompt))
function historyMenu(on){
  const section=$('#history')
  $('#versions').setAttribute('aria-expanded',String(on))
  section.hidden=!on
  if(!on)return
  section.replaceChildren()
  const title=document.createElement('small')
  title.className='historyTitle'
  title.textContent='共修改 '+(states.length-1)+' 次'
  section.append(title)
  for(let v=states.length-1;v>=0;v--){
    const btn=document.createElement('button'),name=document.createElement('small')
    if(v===version)btn.className='active'
    btn.textContent='第 '+(v+1)+' 版'
    name.textContent=states[v].note
    btn.append(name)
    btn.onclick=()=>{historyMenu(false);version=v;paint();$('#versions').focus()}
    section.append(btn)
  }
}
$('#versions').onclick=()=>historyMenu($('#history').hidden)
document.addEventListener('click',e=>{if(!e.target.closest('#history,#versions'))historyMenu(false)})
$('#undo').onclick=()=>{if(version>0){version--;paint();notice('已回到第 '+(version+1)+' 版，可从版本列表找回修改')}}
$$('[data-device]').forEach(btn=>btn.onclick=()=>{
  const device=btn.dataset.device
  radios('device',device)
  $('.devices').style.setProperty('--position',device==='phone'?1:0)
  canvas.classList.toggle('phone',device==='phone')
})
function full(on){
  canvas.classList.toggle('expanded',on)
  const btn=$('#expand')
  btn.querySelector('svg').outerHTML=on?config.icons.collapse:config.icons.expand
  btn.querySelector('.action-name').textContent=on?'退出':'全屏'
  btn.title=on?'退出全屏':'全屏预览'
  btn.setAttribute('aria-label',btn.title)
  for(const q of ['header','.assistant'])$(q).inert=on
  document.body.style.overflow=on?'hidden':''
}
$('#expand').onclick=()=>full(!canvas.classList.contains('expanded'))
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('dialog').open)return
  if(!$('#history').hidden)historyMenu(false)
  else if(!$('#gallery').hidden)album.close()
  else if(canvas.classList.contains('expanded'))full(false)
})


const dialog=$('dialog'),body=$('.modalBody')
function modal(title,content,action,fn){
  if(dialog.open)dialog.close()
  $('#dialogTitle').textContent=title
  body.innerHTML=content
  if(action){
    const footer=document.createElement('div')
    footer.className='modalFoot'
    footer.innerHTML='<button class="physical-control v2-button v2-primary"><span class="physical-face"></span></button>'
    footer.querySelector('span').textContent=action
    footer.querySelector('button').onclick=()=>{dialog.close();fn?.()}
    body.append(footer)
  }
  dialog.showModal()
}
$('#x').onclick=()=>dialog.close()
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}}
const steps=$$('button[data-step]')
const screens=[$('#example'),$('#personas'),canvas]
/*LESSONS*/
function stepTo(index,focus=false){
  if(screens[index].hidden){clearTimeout(timer);$('#notice').hidden=true}
  studyMode(index)
  const view=[5,6,4][index]
  if(view!==Number(location.hash.slice(1)||document.body.dataset.start||4)){
    history.replaceState(null,'','#'+view)
  }
  document.title=['认识个人空间','设置伙伴性格','第 1 课 · 灵感启航'][index]+' | Starry 星启'
  historyMenu(false)
  $('nav').style.setProperty('--position',index)
  steps.forEach((button,i)=>{
    if(index===i)button.setAttribute('aria-current','step')
    else button.removeAttribute('aria-current')
    screens[i].hidden=index!==i
  })
  if(focus){
    steps[index].focus({preventScroll:true})
    if(innerWidth<=1000)$('.lesson').scrollIntoView({block:'start'})
  }
}
steps.forEach((button,i)=>{
  button.onclick=()=>stepTo(i)
  button.onkeydown=e=>{
    const next=({ArrowRight:(i+1)%3,ArrowLeft:(i+2)%3,Home:0,End:2})[e.key]
    if(next!==undefined){e.preventDefault();stepTo(next,true)}
  }
})
$('#exampleNext').onclick=()=>stepTo(1,true)
$('#tune').onclick=()=>stepTo(1,true)
$('#useVoice').onclick=savePartner

const classroomHelp=()=>modal('帮助中心','<p>在作品里向下滚动，就能看到整本画册。点月亮或任意一幅画，可以放大翻看。</p><p>在左下角输入一句话，按回车或点箭头发送。试试“加几颗流星”“把月亮放大”“标题改成我的星球”或“介绍改成我喜欢画画”，看看网页会怎么变。</p><p>点版本号可找回旧版。“提交作品”可以把网页下载到自己的电脑。</p><p class="fine">离线演示仅响应预设指令，不连接 AI 或老师端。刷新会清空改动，请先下载要保留的作品。</p>','知道了')
$('#about').onclick=()=>modal('关于星启','<p>在星启，你可以和 AI 伙伴小蓝一起做网页、画画、编小游戏。</p><p>第一课从你的爱好开始。选几幅喜欢的画，告诉小蓝你想怎么展示它们，一起搭建你的个人空间。</p>','知道了')
const helpText=[
  '点「进入学生端」开始体验。这个演示开放了学生端的第一课。',
  '点蓝色的「灵感启航」，看看第一课要做什么。',
  '先看看喵喵的海边小屋，再点右下角的「再学一次」，和小蓝一起做自己的网页。'
]
$('#help').onclick=()=>{
  const tip=helpText[Number(document.body.dataset.view)-1]
  if(!tip){
    if(!$('#example').hidden)return modal('认识个人空间','<p>点卡片可以翻面。用下方箭头翻页，或点圆点跳到想看的那一页。第二页的三间小屋也可以点开。</p><p>准备好后，点右下角的「去设置伙伴性格」。</p>','知道了')
    if(!$('#personas').hidden)return modal('设置伙伴性格','<p>点选喜欢的词，或在输入框里自己写。点「试一试」后，再改一个词试一次，看看两次回答有什么不同。</p><p>点「设定好了，去搭空间」就能保存这次设置。</p><p class="fine">试说使用本地示例句。朗读需要设备上有中文语音。</p>','知道了')
    return classroomHelp()
  }
  modal('帮助中心','<p>'+tip+'</p>','知道了')
}
function downloadWork(){
  const root=space.cloneNode(true)
  root.querySelector('#gallery').hidden=true
  root.querySelector('.site-scroll').removeAttribute('inert')
  root.querySelector('#shelf').replaceChildren()
  root.querySelector('#picture').removeAttribute('src')
  const pictures=JSON.stringify(current().images).replace(/</g,'\\u003c')
  const style='*{margin:0;box-sizing:border-box}body{background:#131f48;font:500 16px Mi,"PingFang SC",sans-serif;display:grid;place-items:center;min-height:100dvh}button{border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;background:none;color:white;font:inherit}img{display:block}[hidden]{display:none!important}.page{width:100%;height:100dvh;container-type:size}#space{border-radius:0}body{overflow:hidden}'
  const title=root.querySelector('#workTitle').innerHTML
  const src='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+config.fonts+style+config.workStyles+'</style><body><div class="page">'+root.outerHTML+'</div><script>const pictures='+pictures+';('+gallery.toString()+')(document.querySelector("#space"),()=>pictures);<\/script></body></html>'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([src],{type:'text/html;charset=utf-8'}))
  a.download=current().title.replace(/[^\p{L}\p{N}_-]/gu,'')+'.html'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function saved(){
  modal('作品已完成','<p id="myTitle"></p><p>下载后，直接打开网页就能看画册。画册里的三幅画也会一起保存。</p><p class="fine">这是本地演示，没有把作品发送给老师。</p>','下载我的网页',downloadWork)
  $('#myTitle').textContent='《'+current().title+'》 · 第 '+(version+1)+' 版 · '+current().images.length+' 幅画'
}
$('#submit').onclick=()=>{
  if(finished.has(current())){saved();return}
  modal('准备好提交了吗？','<p id="myTitle"></p><p>点过月亮了吗？检查一下，画册里有没有你最喜欢的画。</p><p class="fine">本次只演示提交流程，作品不会上传。</p>','确认提交',()=>{
    finished.add(current())
    paint()
    saved()
  })
  $('#myTitle').textContent='《'+current().title+'》 · 第 '+(version+1)+' 版'
  const back=document.createElement('button')
  back.textContent='再看看'
  back.onclick=()=>dialog.close()
  $('.modalFoot').prepend(back)
}
const gotoPage=n=>{location.hash=String(n)}
$('#logo').onclick=()=>gotoPage(1)
$$('[data-page]').forEach(btn=>btn.onclick=()=>gotoPage(btn.dataset.page))
function route(){
  const n=Number(location.hash.slice(1)||document.body.dataset.start||4)
  const isLesson=![1,2,3].includes(n)
  if(dialog.open)dialog.close()
  stopReading()
  historyMenu(false)
  full(false)
  $('#walk').hidden=isLesson
  document.body.dataset.view=String(isLesson?4:n)
  $('main').hidden=!isLesson
  $('.lesson').hidden=!isLesson
  for(const q of ['.crumb','#student','.help .divider'])$(q).hidden=n===1
  $('.crumb i:last-of-type').hidden=!isLesson
  $('.crumb button:last-child').hidden=!isLesson
  for(const item of $$('.crumb button'))item.removeAttribute('aria-current')
  if(n!==1)$(isLesson?'.crumb button:last-child':'.crumb button:nth-of-type(2)').setAttribute('aria-current','page')
  window.scrollTo(0,0)
  if(isLesson){stepTo(n===5?0:n===6?1:2);return}
  $('#walkImage').src=config.boards[n-1]
  document.title=['选择你的身份','AI 创想航线','灵感启航'][n-1]+' | Starry 星启'
  $('#walkImage').alt=document.title
  const targets=$('#walkTargets')
  targets.replaceChildren()
  function hit(x,y,w,h,to,label){
    const btn=document.createElement('button')
    btn.style.cssText='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%;'
    btn.title=label
    btn.setAttribute('aria-label',label)
    btn.onclick=()=>gotoPage(to)
    targets.append(btn)
  }
  if(n===1)hit(17.2,49.63,31.7,28.7,2,'进入学生端')
  if(n===2)hit(20.2,40,12,29,3,'打开第一课 · 灵感启航')
  if(n===3){
    hit(92,14,3,5,2,'关闭课程')
    hit(78.1,87.5,13.5,7.8,4,'再学一次，进入小蓝的课堂')
    hit(1,13.3,11,7.5,2,'打开课程列表')
  }
}
window.addEventListener('hashchange',route)
route()

