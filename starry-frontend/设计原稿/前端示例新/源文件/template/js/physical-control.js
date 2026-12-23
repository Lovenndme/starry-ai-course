export const physicalFace=content=>`<span class="physical-face">${content}</span>`;

const enabled=element=>element?.isConnected&&!element.matches(':disabled,[aria-disabled="true"]')&&!element.closest('fieldset:disabled');

export function bindPressFeedback() {
  let press;
  let hoverSuppressed=false;
  const observer=new MutationObserver(()=>{
    if(press&&!enabled(press.element)) release();
  });

  function release() {
    press?.element.removeAttribute('data-pressed');
    observer.disconnect();
    press=null;
  }
  function target(event) {
    const element=event.target.closest?.('.physical-control');
    return enabled(element)?element:null;
  }
  function hold(element,details) {
    if(press?.element!==element) release();
    press={element,...details};
    observer.observe(element,{attributes:true,attributeFilter:['disabled','aria-disabled']});
    const field=element.closest('fieldset');
    if(field) observer.observe(field,{attributes:true,attributeFilter:['disabled']});
    element.setAttribute('data-pressed','');
  }

  function trackHoverInput({pointerType}) {
    if(!pointerType) return;
    const suppress=pointerType!=='mouse';
    if(suppress===hoverSuppressed) return;
    hoverSuppressed=suppress;
    document.documentElement.toggleAttribute('data-physical-hover-suppressed',suppress);
  }

  document.addEventListener('pointerover',trackHoverInput,{passive:true});
  document.addEventListener('pointerdown',event=>{
    trackHoverInput(event);
    if(event.button!==0||!event.isPrimary) return;
    const element=target(event);
    if(!element) {release();return;}
    const {pointerId:id,clientX:x,clientY:y,pointerType}=event;
    hold(element,{id,x,y,touch:pointerType==='touch'});
  },{passive:true});
  document.addEventListener('pointermove',event=>{
    trackHoverInput(event);
    if(!press||press.id!==event.pointerId) return;
    const {clientX:x,clientY:y}=event;
    const {left,right,top,bottom}=press.element.getBoundingClientRect();
    if(x<left||x>right||y<top||y>bottom||(press.touch&&Math.hypot(x-press.x,y-press.y)>9)) release();
  },{passive:true});
  for(const name of ['pointerup','pointercancel','lostpointercapture']) {
    document.addEventListener(name,event=>{if(press?.id===event.pointerId) release();},{passive:true});
  }
  document.addEventListener('dragstart',release);
  document.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||![' ','Enter'].includes(event.key)) return;
    const element=target(event);
    if(!element||(event.key===' '&&element.matches('a'))) return;
    if(event.repeat) {event.preventDefault();return;}
    hold(element,{key:event.key});
  });
  document.addEventListener('keyup',event=>{if(press?.key===event.key) release();});
  document.addEventListener('focusout',event=>{if(press?.key&&press.element.contains(event.target)) release();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden) release();});
  window.addEventListener('blur',release);
  window.addEventListener('pagehide',release);
}
