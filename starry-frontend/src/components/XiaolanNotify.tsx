import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Icon } from '../assets/icons';
import { isCalling, mayOffer, setCalling } from '../lib/xiaolanNotify';
import { ChatIcon } from './XiaolanReply';
import '../styles/xiaolan-notify.css';

/** 「做好了叫我」 beside a wait that began at `since`, once it is long enough to go and do something else. */
export function CallOffer({ since }: { since?: number }) {
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState<'offer' | 'asking' | 'on'>('offer');
  useEffect(() => {
    if (step === 'on') {
      const timer = setTimeout(setShown, 2400, false);
      return () => clearTimeout(timer);
    }
    if (!since) { setShown(false); return; }
    // Not in the same breath as the window opening on a wait that is long already.
    const timer = setTimeout(() => setShown(mayOffer()), Math.max(1200, since + 20000 - Date.now()));
    return () => clearTimeout(timer);
  }, [since, step]);
  async function accept() {
    setStep('asking');
    if (await setCalling(true) === 'granted') setStep('on'); else setShown(false);
  }
  return <div className="xl-notify"><div data-shown={shown || undefined}>
    {step === 'offer' ? <>
      <button type="button" className="xl-action" onClick={() => void accept()}><ChatIcon name="bell"/>做好了叫我</button>
      <button type="button" className="xl-tool" aria-label="不用叫我" data-xl-tip="不用了" onClick={() => { void setCalling(false); setShown(false); }}><Icon name="close"/></button>
    </> : <span role="status">{step === 'on' ? <><Icon name="tick"/>好了会叫你</> : '点「允许」就好'}</span>}
  </div></div>;
}

/** Turns the calls on or off, and says how it went. */
export async function switchCalls() {
  const on = isCalling(), answer = await setCalling(!on), safari = /Apple/.test(navigator.vendor);
  const say = (kind: 'success' | 'error' | 'message', title: string, description?: ReactNode) =>
    toast[kind](title, { id: 'xiaolan-notify', description, duration: description ? 9000 : undefined });
  const whole = (words: string) => <span className="xl-whole">{words}</span>;
  if (on) say('success', '好，不叫你了');
  else if (answer === 'granted') say('success', '好了会叫你', <>没看到小蓝弹出来的话，去{/Mac/.test(navigator.userAgent)
    ? whole('「系统设置 → 通知」') : <> Windows 的{whole('「设置 → 系统 → 通知」')}</>}里打开{
    // macOS lists the browsers, but for Safari each website.
    safari ? '这个网站' : '浏览器'}。</>);
  else if (answer === 'denied') say('error', '浏览器不让小蓝叫你', safari
    ? <>去 Safari 的{whole('「设置 → 网站 → 通知」')}里选{whole('「允许」，再试一次。')}</> : '点网址左边的小图标，打开「通知」，再试一次。');
  else say('message', '还没打开，点了「允许」小蓝才能叫你');
}
