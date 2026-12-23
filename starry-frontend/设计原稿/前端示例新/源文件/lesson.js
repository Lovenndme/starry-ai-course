// 05 · 认识个人空间
const titles=[
  ['想一想',$('#question').textContent,$('#clue').textContent],
  ['看一看','喵喵把个人空间做成了一座小岛','点开岛上的三间小屋，看看喵喵把什么放在了里面。'],
  ['选一选','你会怎么介绍自己的爱好？','哪句话能让第一次来的朋友看出你喜欢画什么？'],
  ['试一试','怎样让朋友知道月亮可以点？','如果点月亮能打开画册，哪句话最适合放在月亮旁边？'],
  ['说一说','把想法连起来，告诉你的 AI 伙伴','读一读喵喵的想法。换成你的爱好，你会怎么说？']
]
const slides=$$('#example .slide')
let page=0
const seenCards=new Set()
$$('.flip').forEach((btn,i)=>{
  btn.onclick=()=>{
    const revealed=btn.getAttribute('aria-pressed')!=='true'
    const answer=btn.querySelector('.reveal')
    btn.setAttribute('aria-pressed',String(revealed))
    btn.setAttribute('aria-label',revealed?answer.innerText.replaceAll('\n',' '):'翻开第 '+(i+1)+' 张卡片')
    if(revealed)seenCards.add(i)
    $('#turnCount').textContent=seenCards.size
    $$('.mini-progress i').forEach((part,n)=>part.classList.toggle('seen',n<seenCards.size))
  }
})
function turnTo(index){
  page=index
  const [topic,title,clue]=titles[index]
  $('#activity').textContent=topic
  $('#counter').textContent=(index+1)+' / '+titles.length
  $('#question').textContent=title
  $('#clue').textContent=clue
  slides.forEach((el,i)=>el.hidden=i!==page)
  $$('#pageDots button').forEach((el,i)=>{
    if(i===page)el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  })
  $('#slidePrev').disabled=page===0
  $('#slideNext').disabled=page===slides.length-1
  if(index===1&&!$('#island').src)$('#island').src=config.example
  if(innerWidth<=1000&&$('#example').getBoundingClientRect().top<0)$('#example').scrollIntoView({block:'start'})
}
slides.forEach((_,i)=>{
  const dot=document.createElement('button')
  dot.setAttribute('aria-label','第 '+(i+1)+' 页，'+titles[i][0])
  dot.onclick=()=>turnTo(i)
  $('#pageDots').append(dot)
})
$('#slidePrev').onclick=()=>turnTo(Math.max(0,page-1))
$('#slideNext').onclick=()=>turnTo(Math.min(slides.length-1,page+1))
$('#example').onkeydown=e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    turnTo(Math.min(slides.length-1,Math.max(0,page+(e.key==='ArrowRight'?1:-1))))
    $$('#pageDots button')[page].focus({preventScroll:true})
  }
}
const huts=[
 ['关于我','我是喵喵。退潮的时候，我爱提着小桶去海边，找形状特别的贝壳。'],
 ['我的画册','这是我画的彩虹桥。如果踩着彩虹往上走，能走到云朵上吗？'],
 ['贝壳收藏','我给最喜欢的三枚贝壳取了名字。粉红的是小扇子，白色的是小月亮，尖尖的是冰淇淋。']
]
$$('[data-hut]').forEach((btn,i)=>btn.onclick=()=>{
  modal(huts[i][0],'<p>'+huts[i][1]+'</p>','回到小岛')
  if(i===1){
    const pic=new Image()
    pic.src=config.initial[2].src
    pic.alt='彩虹桥'
    pic.className='hut-art'
    body.prepend(pic)
  }
})
const questions=[
 {correct:1,answers:[
   ['我有很多爱好。','朋友还猜不出你喜欢画什么。再选一句试试。'],
   ['我喜欢画画，最爱画戴着光环的星球。','猜到了！朋友读到这句话，就能想象出你画的星球。'],
   ['我每天放学后都很忙。','忙着做什么呢？选一句能说出具体爱好的话。']
 ]},
 {correct:2,answers:[
   ['今天的月亮好亮！','看见月亮啦！还需要告诉朋友可以做什么。'],
   ['欢迎来我的网页。','很热情！再找一句能让朋友知道怎么打开画册的话。'],
   ['点点月亮，看看我的画。','对啦！朋友知道了点哪里，也知道点开能看到什么。']
 ]}
]
$$('.quiz').forEach((area,n)=>{
  const item=questions[n]
  const tip=document.createElement('p')
  tip.setAttribute('role','status')
  tip.textContent='点一个选项，看看提示。'
  item.answers.forEach(([label,response],i)=>{
    const btn=document.createElement('button')
    btn.className='v2-button physical-control'
    btn.innerHTML='<span class="physical-face"><b>'+'ABC'[i]+'</b>'+label+'</span>'
    btn.setAttribute('aria-pressed','false')
    btn.onclick=()=>{
      for(const option of area.querySelectorAll('button'))option.setAttribute('aria-pressed',String(btn===option))
      tip.textContent=response
      tip.className=item.correct===i?'yes':'retry'
    }
    area.append(btn)
  })
  area.append(tip)
})
turnTo(0)

// 06 · 伙伴设置草稿与已应用配置分开，试说不会插入主聊天。
const presets={
  name:['小蓝','豆豆','星星','团子','闪电'],
  trait:['好奇','勇敢','幽默','有点害羞','酷酷的','爱讲冷知识'],
  style:['爱说短句','像宇宙播报员','像小海盗','像古代诗人','温柔慢慢说','爱用表情']
}
const fields=$$('.setting')
const profile=()=>Object.fromEntries(fields.map(el=>[el.dataset.field,el.querySelector('input').value.trim()]))
let partner=profile()
function ready(){
  const ok=Object.values(profile()).every(Boolean)
  $('#tryIt').disabled=!ok
  $('#useVoice').disabled=!ok
}
fields.forEach(block=>{
  const key=block.dataset.field
  const field=block.querySelector('input')
  const buttons=block.querySelector('.presets')
  function sync(){
    for(const btn of buttons.children)btn.setAttribute('aria-pressed',String(btn.dataset.value===field.value.trim()))
    ready()
  }
  field.addEventListener('input',sync)
  presets[key].forEach((name,i)=>{
    const btn=document.createElement('button')
    btn.className='physical-control v2-button pick'
    btn.dataset.value=name
    if(key==='trait')btn.dataset.choice=i
    btn.innerHTML='<span class="physical-face">'+config.icons.tick+name+'</span>'
    btn.onclick=()=>{field.value=name;sync()}
    buttons.append(btn)
  })
  sync()
})
const testPhrases=['介绍一下你自己吧！','一起去太空吧！','我画了一颗星星。','给画廊取个名吧！']
let phrase=0, previous=null
const comments={
  '好奇':['月亮背面藏着什么呢？','第一站去哪颗星球呢？','它住在哪个星座呢？','你猜星星会喜欢这个名字吗？'],
  '勇敢':['我敢第一个飞向月亮！','我来领航，穿过小行星带！','敢不敢再画一整条银河？','咱们把招牌挂到月亮上！'],
  '幽默':['我的尾巴比我先学会了画画！','带上饼干，别让黑洞先吃了！','它眨了眨眼，想当你的模特！','这回月亮要来买门票啦！'],
  '有点害羞':['我可以悄悄看看你的画吗？','我能坐在你旁边吗？','我偷偷给它画个笑脸，好吗？','小声念一遍，好听吗？'],
  '酷酷的':['我负责点亮星空。','航线已定，出发。','够亮，挂在正中间。','就用这个，够酷。'],
  '爱讲冷知识':['你知道吗？月亮的光来自太阳。','从太空看，地球像一颗蓝色弹珠。','太阳也是一颗恒星。','银河里有许多像太阳一样的星星。']
}
function styleLine(text,p){
  switch(p.style){
    case '爱说短句':return text
    case '像宇宙播报员':return '滴滴！这里是'+p.name+'号空间站。'+text
    case '像小海盗':return '嘿，船长！'+text+'扬帆，去寻宝！'
    case '像古代诗人':return '星光落笔尖，明月照画卷。'+text
    case '温柔慢慢说':return '来，我们慢慢说。'+text+'我会一直陪着你。'
    case '爱用表情':return '✨ '+text+' 🌙'
    default:return '用「'+p.style+'」的方式来试试！'+text
  }
}
function audition(p,n){
  const intro=['你好，我是'+p.name+'！','好呀，'+p.name+'来啦！','哇，'+p.name+'看到啦！','就叫「'+p.name+'的星光画廊」吧！'][n]
  const detail=Object.hasOwn(comments,p.trait)?comments[p.trait][n]:'你给我选了「'+p.trait+'」，我们一起创作吧！'
  if(n===0&&p.style==='像宇宙播报员')return '呼叫喵喵！这里是'+p.name+'号空间站。'+detail
  return styleLine(intro+detail,p)
}
let speaking=false
function stopReading(){
  if(speaking)window.speechSynthesis?.cancel()
  speaking=false
}
function readAloud(message){
  const localVoice=window.speechSynthesis?.getVoices().find(v=>v.localService&&/^zh([-_]|$)/i.test(v.lang))
  if(!localVoice){notice('这台设备没有可用的本地中文语音，可以先看文字。');return}
  stopReading()
  const utterance=new SpeechSynthesisUtterance(message.text)
  utterance.lang=localVoice.lang
  utterance.voice=localVoice
  utterance.rate=message.style==='温柔慢慢说'?.78:1
  utterance.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))notice('暂时无法朗读，可以先看文字。')}
  speaking=true
  window.speechSynthesis.speak(utterance)
}
function renderTest(selector,message){
  const panel=$(selector),content=panel.querySelector('.reply-body')
  panel.querySelector('.empty').hidden=true
  panel.classList.add('filled')
  content.hidden=false
  content.innerHTML='<div class="reply-meta"><b></b><span></span><button>'+config.icons.speaker+'朗读</button></div><p class="asked"></p><p class="says"></p>'
  const meta=content.querySelector('.reply-meta')
  meta.prepend($('.bot img').cloneNode(true))
  meta.querySelector('img').alt=''
  meta.querySelector('b').textContent=message.name
  meta.querySelector('span').textContent=message.trait+' · '+message.style
  meta.querySelector('button').onclick=()=>readAloud(message)
  content.querySelector('.asked').textContent='喵喵说“'+message.prompt+'”'
  content.querySelector('.says').textContent=message.text
}
$('#shuffle').onclick=()=>{
  phrase=(phrase+1)%testPhrases.length
  $('#testSentence').textContent=testPhrases[phrase]
}
$('#tryIt').onclick=()=>{
  stopReading()
  if(previous)renderTest('.was',previous)
  const p=profile()
  previous={...p,prompt:testPhrases[phrase],text:audition(p,phrase)}
  renderTest('.now',previous)
  if(innerWidth<=730)$('#compare').scrollIntoView({block:'nearest'})
}
function savePartner(){
  partner=profile()
  const {name,trait}=partner
  const title=$('.identity h1')
  title.textContent=name
  title.classList.toggle('long-name',Array.from(name).length>4)
  $('.bigfox').alt=name
  $('.assistant').setAttribute('aria-label',name+'对话区')
  for(const avatar of $$('.bot img'))avatar.alt=name
  $('#tagline').textContent=trait.length<=4?trait+'的 AI 创作伙伴':'你的 AI 创作伙伴'
  input.placeholder='想改哪里？告诉'+name+'吧'
  input.setAttribute('aria-label','给'+name+'发消息')
  $('#listenCopy').textContent='听课时间，'+name+'会安静地陪着你。'
  $('#setupCopy').textContent='先给'+name+'定个性吧'
  stepTo(2,true)
  line(audition(partner,0))
}
function inCharacter(response,change){
  const tail={
    '好奇':'shoot' in change?'你觉得像不像星星在赛跑？':'',
    '勇敢':'再试试新点子吧！','幽默':'月亮都想点个赞！','有点害羞':'你喜欢吗？','酷酷的':'搞定。','爱讲冷知识':'你知道吗？太阳也是一颗恒星。'
  }
  return styleLine(response+(Object.hasOwn(tail,partner.trait)?tail[partner.trait]:''),partner)
}
function studyMode(index){
  stopReading()
  $('#lessonStatus').hidden=index!==0
  $('#setupStatus').hidden=index!==1
  $('#chatform').hidden=index!==2
  if(index===1&&$('#personas').hidden)$('#personas').scrollTop=0
}

