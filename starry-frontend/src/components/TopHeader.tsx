import { Fragment, useState } from 'react';
import { Icon, studentUrl } from '../assets/icons';
import { DemoModeSwitch } from './DemoModeSwitch';
import { ModalDialog } from './ModalDialog';

export interface Crumb {
  label: string;
  href?: string;
  onClick?: () => void;
}

interface TopHeaderProps {
  crumbs: Crumb[];
  helpText: string[];
}

const logoUrl =
  (typeof window !== 'undefined' && (window as unknown as { __STARRY_LOGO_DATA_URI__?: string }).__STARRY_LOGO_DATA_URI__) ||
  `${import.meta.env.BASE_URL}assets/starry-logo.png`;

/** 全站共享顶栏：高 69，品牌字标 + 面包屑 + 关于/帮助/学生。 */
export function TopHeader({ crumbs, helpText }: TopHeaderProps) {
  const [dialog, setDialog] = useState<'about' | 'help' | null>(null);

  return (
    <header className="shell-header">
      <div className="shell-course">
        <button type="button" id="logo" title="返回首页" onClick={() => (window.location.hash = '#1')}>
          <img src={logoUrl} alt="Starry 星启" />
        </button>
        <nav className="shell-crumb" aria-label="当前位置">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <Fragment key={`${c.label}-${i}`}>
                {i > 0 && <i aria-hidden="true">/</i>}
                <button
                  type="button"
                  aria-current={last ? 'page' : undefined}
                  onClick={() => {
                    if (c.onClick) c.onClick();
                    else if (c.href) window.location.hash = c.href;
                  }}
                >
                  {c.label}
                </button>
              </Fragment>
            );
          })}
        </nav>
      </div>
      <DemoModeSwitch />
      <div className="shell-help">
        <button type="button" onClick={() => setDialog('about')}>
          关于星启
        </button>
        <button type="button" onClick={() => setDialog('help')}>
          <Icon name="help" size={15} />
          帮助中心
        </button>
        <span className="shell-divider" aria-hidden="true" />
        <button type="button" className="shell-student" title="个人中心" onClick={() => (window.location.hash = '#profile')}>
          <img src={studentUrl} alt="" />
          喵喵
        </button>
      </div>

      <ModalDialog open={dialog === 'about'} title="关于星启" onClose={() => setDialog(null)}>
        <p>在星启，你可以和 AI 伙伴小蓝一起做网页、画画、编小游戏。</p>
        <p>学完 4 门基础课，小蓝会变成全能小蓝，陪你把任何奇思妙想变成作品。</p>
      </ModalDialog>
      <ModalDialog open={dialog === 'help'} title="帮助中心" onClose={() => setDialog(null)}>
        {helpText.map((t, i) => (
          <p key={i} className={i === helpText.length - 1 && helpText.length > 1 ? 'fine' : undefined}>
            {t}
          </p>
        ))}
      </ModalDialog>
    </header>
  );
}
