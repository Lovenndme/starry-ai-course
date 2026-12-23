// Starry classroom illustration assets
let seed=41
function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const svg=(view,body)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'">'+body+'</svg>'
const dot=(x,y,r,c,o=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" opacity="'+o+'"/>'
const twinkle=(x,y,r,c,o=1)=>`<path transform="translate(${x} ${y}) scale(${r})" fill="${c}" opacity="${o}" d="M0-1Q.13-.12 .78 0Q.13 .12 0 1Q-.13 .12-.78 0Q-.13-.12 0-1"/>`
const ring=`<g transform="rotate(-22)">
<defs><linearGradient id="p" x1=".2" y1="0" x2=".75" y2="1"><stop stop-color="#ffd6e7"/><stop offset=".45" stop-color="#ea97c6"/><stop offset="1" stop-color="#9967c4"/></linearGradient><clipPath id="disk"><circle r="46"/></clipPath></defs>
<ellipse rx="78" ry="14" stroke="#f8bc79" fill="none" stroke-width="6"/>
<circle r="46" fill="url(#p)"/>
<g clip-path="url(#disk)" fill="none"><path d="M-46-29 Q-10-10 50-25" stroke="#ffe2da" stroke-width="10"/><path d="M-54-13Q-18 1 45-12" stroke="#ffd4cb" stroke-width="4"/><path d="M-46 12Q6 39 49 13" stroke="#bc7fd7" stroke-width="14"/><path d="M-46 22Q0 40 49 25" stroke="#fbadd6" stroke-width="5"/><path d="M-35 -7C-44 68 72 17 15-50" stroke="#7158ba" stroke-width="25" opacity=".23"/></g>
<path d="M-78 0C-78 22 78 22 78 0" stroke="#ffd277" stroke-width="7" fill="none"/><path d="M-80 0C-80 31 80 31 80 0" stroke="#ffeba9" stroke-width="1.8" fill="none" opacity=".7"/><path d="M-73 4Q-66 10-40 12" fill="none" stroke="#fff6c4" stroke-width="3" stroke-linecap="round"/></g>`
const rocket=`<g stroke-linecap="round" stroke-linejoin="round">
<defs><linearGradient id="tin"><stop stop-color="#efbddd"/><stop offset=".3" stop-color="#fff3df"/><stop offset=".66" stop-color="#fff6e8"/><stop offset="1" stop-color="#93b1f4"/></linearGradient></defs>
<path d="M-13 34Q-15 55 0 71Q16 55 13 34" fill="#ff9859"/><path d="M-8 34Q-8 49 0 59Q7 49 8 34" fill="#ffed8a"/>
<path d="M-18 3Q-38 13-36 51L-13 30M18 3Q38 13 36 51L13 30" fill="#ef626d"/>
<path d="M-16 29L-13 41H13L16 29" fill="#6575bf"/>
<path d="M-19 33C-31-10-14-44 0-55C15-42 30-11 19 33Z" fill="url(#tin)"/>
<path d="M-15-34Q-10-46 0-55Q10-46 15-34Q0-30-15-34" fill="#ff796b"/>
<path d="M-21 23Q0 26 21 23L19 33Q0 36-19 33Z" fill="#ff736a"/>
<circle cy="-5" r="13" fill="#5068af"/><circle cy="-5" r="9" fill="#70d2fd"/><path d="M-6-6Q-6-10 0-11" fill="none" stroke="white" stroke-width="3"/>
</g>`
const cloud=(d,fill,opacity=1)=>'<path d="'+d+'" fill="'+fill+'" opacity="'+opacity+'"/>'
let stars=''
for(let i=0;i<182;i++){
 const x=Math.round(rnd()*960),y=Math.round(rnd()*525)
 if(x>224&&x<737&&y<158||Math.hypot(x-480,y-266)<113)continue
 stars+=dot(x,y,(rnd()**3*1.7+.55).toFixed(1),['#afcdfc','#fff5cf','#ffe5ff'][i%3],(.28+rnd()*.62).toFixed(2))
}
stars+=[[88,88,9],[270,183,6],[193,336,8],[382,301,11],[572,203,13],[826,130,10],[759,280,6],[306,369,9],[877,356,10],[49,249,7],[639,368,6],[191,124,6],[702,82,11],[255,88,9],[503,31,5],[417,173,7],[636,261,7],[558,343,6],[116,398,5],[730,162,5]].map(([x,y,r],i)=>twinkle(x,y,r,['#ffda84','#a6dfff','#fff7c6','#f5f5ff'][i%4])).join('')
const sky=svg('0 0 960 540',`<defs>
<linearGradient id="n" x2=".24" y2="1"><stop stop-color="#172556"/><stop offset=".55" stop-color="#2d3e88"/><stop offset="1" stop-color="#7571bb"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#f093a9" stop-opacity=".31"/><stop offset="1" stop-color="#9d87ef" stop-opacity="0"/></radialGradient>
<linearGradient id="mist" x2=".1" y2="1"><stop stop-color="#bcb3ed"/><stop offset="1" stop-color="#8588d1"/></linearGradient>
<linearGradient id="ice" x2=".24" y2="1"><stop stop-color="#98c3f8"/><stop offset="1" stop-color="#6768c4"/></linearGradient>
<linearGradient id="night" x2=".3" y2="1"><stop stop-color="#526bb5"/><stop offset="1" stop-color="#253573"/></linearGradient>
<linearGradient id="trail"><stop stop-color="#c8d6ff" stop-opacity="0"/><stop offset="1" stop-color="#c8d6ff"/></linearGradient>
</defs>
<path fill="url(#n)" d="M0 0h960v540H0z"/><ellipse cx="488" cy="355" rx="415" ry="350" fill="url(#halo)"/>
${stars}
<g fill="none" stroke="url(#trail)" stroke-linecap="round"><path d="M-32 7L100 7" transform="translate(254 31) rotate(153)" stroke-width="1.7"/><path d="M0 0H88" transform="translate(904 28) rotate(153)" stroke-width="1.4"/></g>
${twinkle(162,70,5,'#fff')}${twinkle(826,68,5,'#fff')}
<path d="M648 172L676 201L713 201L748 240L778 224" fill="none" stroke="#a0cdfb" stroke-width="1.1" opacity=".4"/>
${[[648,172],[676,201],[713,201],[748,240],[778,224]].map(([x,y],i)=>dot(x,y,i%2?2.4:3.2,'#bee3ff',.85)).join('')}
<g transform="translate(149 220) scale(.81)">${ring}</g>
<circle cx="224" cy="189" r="7" fill="#d8b4ee"/><circle cx="224" cy="186" r="5" fill="#ffddd8"/>
<path d="M595 460Q767 403 695 350C647 317 613 398 701 366Q749 350 809 271" stroke="#d6e0ff" stroke-opacity=".58" stroke-width="2.5" stroke-dasharray="3 8" stroke-linecap="round" fill="none"/>
<g transform="translate(817 252) rotate(32) scale(.82)">${rocket}</g>
<g>
${cloud('M0 331Q40 305 85 372Q129 361 148 402Q226 357 263 434Q317 401 375 460Q409 453 445 490Q477 459 523 465Q568 433 591 452Q642 389 703 422Q738 376 802 398Q811 347 864 353Q899 292 960 313V544H0Z','url(#mist)')}
${cloud('M0 298Q65 304 72 383Q147 357 164 429Q217 420 239 456Q300 416 350 472Q426 458 446 511Q500 463 551 496Q595 444 634 463Q702 408 744 450Q780 407 833 409Q868 346 931 367Q939 343 960 344V544H0Z','url(#ice)')}
${cloud('M0 382Q43 353 85 433Q127 405 164 462Q211 444 243 489Q283 470 326 510Q400 473 442 519Q511 479 558 512Q588 474 658 495Q685 448 744 473Q780 434 826 455Q846 396 891 401Q920 348 960 374V544H0Z','url(#night)')}
${cloud('M0 432Q47 405 93 467Q145 454 175 503Q224 484 254 527Q321 493 359 545H0ZM960 428Q911 381 864 463Q811 451 788 493Q733 477 706 523Q649 504 610 544H960Z','#293c82')}
${cloud('M0 478Q33 454 73 501Q120 487 151 542H0ZM960 471Q905 442 881 510Q844 499 827 541H960Z','#1d2c60')}
${[[67,439],[153,472],[238,457],[347,511],[743,481],[901,425],[834,514],[621,491],[23,365]].map(([x,y],i)=>twinkle(x,y,i%2?5:8,i%2?'#b4deff':'#ffe09d')).join('')}
</g>`)
const moon=svg('0 0 210 210',`<defs><radialGradient id="gl" cx=".32" cy=".25" r=".79"><stop stop-color="#fffcd2"/><stop offset=".5" stop-color="#ffe68e"/><stop offset=".88" stop-color="#ffce5b"/><stop offset="1" stop-color="#eeaa49"/></radialGradient>
<linearGradient id="h" x2="0" y2="1"><stop stop-color="#fff5cb"/><stop offset="1" stop-color="#ffe694" stop-opacity="0"/></linearGradient></defs>
<circle cx="105" cy="105" r="94" fill="url(#gl)"/>
<path d="M21 99C21 44 92-12 160 38" fill="none" stroke="url(#h)" stroke-width="8" stroke-linecap="round"/>
<g fill="#e4a847" opacity=".37"><circle cx="67" cy="62" r="14"/><circle cx="88" cy="44" r="5"/><circle cx="155" cy="75" r="9"/><circle cx="91" cy="164" r="9"/><circle cx="72" cy="158" r="4"/><circle cx="166" cy="147" r="6"/></g>
<g fill="#ff9276" opacity=".65"><ellipse cx="61" cy="126" rx="13" ry="8"/><ellipse cx="149" cy="126" rx="13" ry="8"/></g>
<g fill="none" stroke="#83501f" stroke-width="6" stroke-linecap="round"><path d="M62 104q11 13 22 0M126 104q11 13 22 0"/><path d="M96 126q9 10 18 0" stroke-width="5"/></g>
`) 
function card(i){
let pic=[
`<rect width="300" height="210" fill="#423f89"/><circle cx="52" cy="58" r="20" fill="#84bbea"/><path d="M0 174Q143 118 300 179V210H0Z" fill="#817ac8"/><g transform="translate(155 94) scale(1.27)">${ring}</g>`,
`<rect width="300" height="210" fill="#85c8ed"/><path d="M0 120Q43 98 79 148Q137 125 166 166Q236 113 300 149V210H0Z" fill="#eff7ff"/><path d="M74 211L180 54" stroke="#fff4d3" stroke-width="25"/><g transform="translate(161 84) rotate(34) scale(1.32)">${rocket}</g>`,
`<rect width="300" height="210" fill="#a4dcf5"/><circle cx="229" cy="42" r="29" fill="#ffd578"/>${['#fe806f','#ffae50','#ffda6a','#62cdb7','#7098ee','#af86db'].map((c,j)=>'<circle cx="142" cy="165" r="'+(111-j*12)+'" fill="none" stroke="'+c+'" stroke-width="12.6"/>').join('')}<path d="M0 138Q45 97 74 148Q121 131 131 172Q158 141 187 166Q206 125 241 143Q261 107 300 116V210H0Z" fill="white"/>`
][i]
return svg('0 0 300 210',pic+twinkle(31,84,12,'#fff5cf')+twinkle(260,91,16,'#fff5cf')+twinkle(103,30,8,'white')+twinkle(202,139,9,'white'))
}
module.exports={sky,moon,planet:svg('-85 -59 170 118',ring),rocket:svg('-45 -60 90 140',rocket),cards:[0,1,2].map(card),star:twinkle}
