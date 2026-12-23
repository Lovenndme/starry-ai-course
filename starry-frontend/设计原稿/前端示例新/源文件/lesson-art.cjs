// Illustrations shared by the discovery deck and the partner form.
const svg=(view,body)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'" aria-hidden="true">'+body+'</svg>'
const sparkle=(x,y,s,c)=>'<path fill="'+c+'" transform="translate('+x+' '+y+') scale('+s+')" d="M0-1Q.14-.13 .85 0Q.14 .13 0 1Q-.14 .13-.85 0Q-.14-.13 0-1Z"/>'
const icons={
 arrow:'<path d="M3 12h17M13 5l7 7-7 7"/>',
 bulb:'<path d="M9 17c0-4-4-3.3-4-8a7 7 0 0 1 14 0c0 4.7-4 4-4 8Z" fill="#ffdd71"/><path d="M9 20h6m-5 2h4M9 9l3 3 3-3m-3 3v5"/>',
 headsets:'<path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14a3 3 0 0 1 3-3h1v9H6a3 3 0 0 1-3-3Zm18 0a3 3 0 0 0-3-3h-1v9h1a3 3 0 0 0 3-3Z"/>',
 dice:'<rect x="2.5" y="8.7" width="12.7" height="12.7" rx="3"/><path d="M7.4 6.2 10.6 3a2.7 2.7 0 0 1 3.8 0l6.4 6.4q2 2 0 4l-3 3"/><path d="M6.7 13h.05m4.25 4h.05M13 6.5h.05m4.65 4.7h.05" stroke-width="2.7"/>',
 spark:'<path d="M10 3.5C11.3 11 11.7 11.5 19 13c-7.3 1.5-7.7 2-9 9-1.4-7-1.7-7.5-9-9C8.3 11.5 8.6 11 10 3.5ZM19 2v6m-3-3h6"/>',
 speaker:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8.5q3 3.5 0 7m3-10q5.5 6.5 0 13"/>',
 again:'<path d="M4 5v6h6M5 10a8 8 0 1 1 .8 7"/>',
 personIcon:'<rect x="2" y="4" width="20" height="16" rx="4" fill="#d8efff"/><circle cx="9" cy="10" r="2" fill="#6bb1f9"/><path d="M6 16c1-3 5-3 6 0m3-6h4m-4 4h3"/>',
 moodIcon:'<circle cx="12" cy="12" r="9.5" fill="#fff0ba"/><path d="M7.7 13.3q4.3 6 8.6 0M9 9h.05M15 9h.05"/>',
 voiceIcon:'<path d="M3 6q0-3 4-3h10q4 0 4 4v7q0 4-4 4h-6l-6 4v-4q-2-1-2-4Z" fill="#ebe2ff"/><path d="M8 10v2m4-5v8m4-6v3"/>'
}
const speech=svg('0 0 136 76',
 '<path d="M62 15h37q14 0 14 14v11q0 13-12 14l1 10-16-10H62Q49 54 49 41V28Q49 15 62 15" fill="#d4e7f9"/>'+
 '<path d="M37 10h36q14 0 14 14v13q0 14-14 14H51L36 62l1-11Q23 51 23 37V24Q23 10 37 10Z" fill="#f7fcff" stroke="#a7cfed" stroke-width="3"/>'+
 '<g fill="#8abbdf"><circle cx="42" cy="31" r="3.7"/><circle cx="55" cy="31" r="3.7"/><circle cx="68" cy="31" r="3.7"/></g>'+sparkle(105,8,7,'#ffd16a')+sparkle(11,49,5,'#a5c6ec'))
const qm=svg('0 0 76 98','<path d="M13 25C17 9 32 5 46 8s23 15 16 29c-6 11-23 13-23 26" fill="none" stroke="#fffaf2" stroke-width="14" stroke-linecap="round"/><circle cx="39" cy="86" r="8.6" fill="#fffaf2"/>')
function night(i){
 let s=(i+3)*149
 function pick(){s=(s*48271)%2147483647;return s/2147483647}
 let stars=''
 for(let j=0;j<65;j++){
   const x=pick()*276,y=pick()*350
   if(x>65&&x<211&&y>110&&y<248)continue
   stars+='<circle cx="'+x.toFixed(2)+'" cy="'+y.toFixed(2)+'" r="'+(.6+pick()*1.05).toFixed(1)+'" fill="#e4f5ff" opacity="'+(.25+pick()*.65).toFixed(2)+'"/>'
 }
 const places=[[[112,47,5],[204,101,10],[54,178,6],[230,264,6],[76,280,9],[192,310,4]],[[43,65,9],[221,54,5],[58,217,6],[222,159,8],[145,287,5],[196,278,8]],[[48,105,9],[199,54,6],[229,202,6],[52,250,6],[106,303,5],[225,270,9]]][i]
 stars+=places.map(([x,y,r],j)=>sparkle(x,y,r,['#ffd16c','#b1e6ff','#fff7d6'][j%3])).join('')
 return svg('0 0 276 350',stars)
}
const clouds=svg('0 0 280 86','<path d="M0 0Q25 2 34 27Q60 18 75 44Q105 28 126 52Q173 23 197 42Q214 19 243 27Q253 5 280 3V86H0Z" fill="#9898ed" opacity=".64"/><path d="M0 19Q22 19 30 44Q62 30 78 62Q112 47 145 69Q169 41 191 59Q227 28 242 44Q258 16 280 17V86H0Z" fill="#6e86d9"/><path d="M0 31Q18 31 26 56Q49 49 64 66Q95 57 109 76Q141 63 161 73Q190 52 213 68Q229 46 249 53Q257 35 280 31V86H0Z" fill="#364e9f"/><path d="M0 49Q17 53 23 73Q46 60 63 81Q91 71 106 84Q131 75 149 85Q167 67 190 80Q214 61 234 71Q254 47 280 56V86H0Z" fill="#253978"/>'+sparkle(34,59,6,'#ffda7e')+sparkle(233,38,5,'#e0f2ff'))
function drawCards(vector){
 const topics=[
  ['我是谁','用一句话介绍自己','“我是喵喵，喜欢把想象中的世界画下来。”','student'],
  ['我喜欢什么','把喜欢的作品放进来','“我画了星球、火箭和彩虹，想把它们放进画廊。”','planet'],
  ['可以怎么玩','给朋友留个小惊喜','“点一点月亮，就能翻开我的画册。”','moon']
 ]
 return topics.map(([title,sub,example,art],i)=>
 '<button class="flip" aria-pressed="false" aria-label="翻开第 '+(i+1)+' 张卡片">'+
 '<span class="turn"><span class="cover" aria-hidden="true">'+
 '<img class="stars" src="'+vector(night(i))+'" alt=""><span class="orbit"></span>'+
 '<img class="orbit-object" alt="" src="@@'+['planet','moon','rocket'][i]+'@@">'+
 '<span class="mystery"><img src="'+vector(qm)+'" alt=""><span>点我翻开</span></span>'+
 '<img class="cloudline" src="'+vector(clouds.replace('<svg ','<svg preserveAspectRatio="none" '))+'" alt=""></span>'+
 '<span class="reveal" aria-hidden="true"><img src="@@'+art+'@@" alt=""><strong>'+title+'</strong><b>'+sub+'</b><span>'+example+'</span><small>@@again@@翻回去</small></span></span></button>'
 ).join('')
}
module.exports={icons,drawCards,speech}

