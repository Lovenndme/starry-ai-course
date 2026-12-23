import { useState } from 'react';
import { Icon, Sparkle } from '../assets/icons';
import { DemoModeSwitch } from '../components/DemoModeSwitch';
import { ModalDialog } from '../components/ModalDialog';
import '../styles/onboarding.css';

const logoUrl =
  (typeof window !== 'undefined' && (window as unknown as { __STARRY_LOGO_DATA_URI__?: string }).__STARRY_LOGO_DATA_URI__) ||
  `${import.meta.env.BASE_URL}assets/starry-logo.png`;

function StudentCardArt() {
  return (
    <svg className="id-art id-art-student" viewBox="0 0 184 166" aria-hidden="true">
      <defs>
        <linearGradient id="id-nb-cover" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#4F93E8" />
          <stop offset="1" stopColor="#1E52B5" />
        </linearGradient>
        <linearGradient id="id-pen" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#B8EBF5" />
          <stop offset="1" stopColor="#62BFE0" />
        </linearGradient>
        <linearGradient id="id-star-g" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#FFE98A" />
          <stop offset="1" stopColor="#FFA928" />
        </linearGradient>
      </defs>
      <ellipse cx="92" cy="144" rx="64" ry="12" fill="#9BC3E8" opacity=".32" />
      <g transform="rotate(-11 92 92)">
        {/* 蓝色立体封皮 */}
        <rect x="20" y="34" width="136" height="98" rx="14" fill="#184397" transform="translate(0 7)" />
        <rect x="20" y="34" width="136" height="98" rx="14" fill="url(#id-nb-cover)" />
        {/* 展开白页 */}
        <path d="M30 42H85Q90 42 90 48V124H30Q26 124 26 118V46Q26 42 30 42Z" fill="#F9FCFF" stroke="#D5E4F4" strokeWidth="1.5" />
        <path d="M90 48Q90 42 96 42H147Q151 42 151 46V118Q151 124 147 124H90Z" fill="#FFFFFF" stroke="#D5E4F4" strokeWidth="1.5" />
        {/* 左页横线 + 右页网格 */}
        <g stroke="#DCE8F4" strokeWidth="1.6" strokeLinecap="round">
          <path d="M37 58h40M37 72h36M37 86h40M37 100h30M37 112h24" />
          <path d="M104 48v70M118 48v70M132 48v70M96 62h49M96 76h49M96 90h49M96 104h49" strokeWidth="1.2" opacity=".8" />
        </g>
        {/* 中缝折影 */}
        <path d="M90 44v80" stroke="#A7C4E3" strokeWidth="2.4" />
        {/* 斜放青蓝铅笔 */}
        <g transform="rotate(34 84 86)">
          <rect x="74" y="36" width="16" height="82" rx="4" fill="url(#id-pen)" stroke="#3E8EC4" strokeWidth="1.6" />
          <rect x="74" y="34" width="16" height="12" rx="3" fill="#467FD2" />
          <path d="M74 118h16l-8 17Z" fill="#FDE4BE" stroke="#C79658" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M79.5 129h5l-2.5 6Z" fill="#2A4A7A" />
        </g>
      </g>
      {/* 右上微立体金星 */}
      <g className="id-star-bob" transform="translate(144 38) rotate(12)">
        <path d="M0-20L5.6-6.6L20-5.4L9 4.2L12.4 18.4L0 10.8L-12.4 18.4L-9 4.2L-20-5.4L-5.6-6.6Z" fill="#E38A12" transform="translate(0 3)" />
        <path d="M0-20L5.6-6.6L20-5.4L9 4.2L12.4 18.4L0 10.8L-12.4 18.4L-9 4.2L-20-5.4L-5.6-6.6Z" fill="url(#id-star-g)" stroke="#FFF3B8" strokeWidth="1.2" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

function TeacherCardArt() {
  return (
    <svg className="id-art id-art-teacher" viewBox="0 0 184 166" aria-hidden="true">
      <defs>
        <linearGradient id="id-board" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#AE8CF7" />
          <stop offset="1" stopColor="#7A5AD6" />
        </linearGradient>
        <linearGradient id="id-clip" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#CBB2FF" />
          <stop offset="1" stopColor="#8E6DE5" />
        </linearGradient>
      </defs>
      <ellipse cx="94" cy="146" rx="58" ry="11" fill="#BCA8E8" opacity=".32" />
      <g transform="rotate(-6 92 86)">
        {/* 紫色夹板底 */}
        <rect x="34" y="24" width="112" height="122" rx="16" fill="#6342BA" transform="translate(0 6)" />
        <rect x="34" y="24" width="112" height="122" rx="16" fill="url(#id-board)" />
        {/* 白纸 */}
        <rect x="44" y="36" width="92" height="100" rx="9" fill="#FFFFFF" />
        {/* 顶部金属夹 */}
        <rect x="64" y="18" width="52" height="22" rx="8" fill="url(#id-clip)" stroke="#6849C2" strokeWidth="1.6" />
        <circle cx="90" cy="24" r="5" fill="#F2EAFF" />
        {/* 绿色书签 */}
        <path d="M112 36h14v24l-7-5-7 5Z" fill="#57CE9B" />
        {/* 左上曲别针 */}
        <path d="M48 42v20a6 6 0 0 0 12 0V36a9 9 0 0 0-18 0v18" fill="none" stroke="#6E52C7" strokeWidth="3.5" strokeLinecap="round" />
        {/* 折线图与文字横线 */}
        <path d="M56 72h42M56 83h54" stroke="#DCE3F5" strokeWidth="4" strokeLinecap="round" />
        <path d="M56 112l16-14 17 9 20-16" fill="none" stroke="#4D8CE8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="56" cy="112" r="3.2" fill="#4D8CE8" />
        <circle cx="72" cy="98" r="3.2" fill="#4D8CE8" />
        <circle cx="89" cy="107" r="3.2" fill="#4D8CE8" />
        <circle cx="109" cy="91" r="3.2" fill="#4D8CE8" />
      </g>
      {/* 右下蓝笔 */}
      <g className="id-pen-bob" transform="translate(132 118) rotate(-32)">
        <rect x="-22" y="-6" width="44" height="12" rx="4" fill="#4A8CE8" stroke="#2D62B8" strokeWidth="1.5" />
        <path d="M22-6l12 6-12 6Z" fill="#FCE2BC" stroke="#C59352" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M30-2l4 2-4 2Z" fill="#2A4A7A" />
      </g>
    </svg>
  );
}

/** 01 · 身份选择：严格 1:1 纯代码组件还原 + 动效 + 双按钮反馈。 */
export function IdentityPage() {
  const [dialog, setDialog] = useState<'about' | 'help' | 'teacher' | null>(null);

  return (
    <div className="id-shell" data-page="identity">
      <header className="shell-header id-header">
        <div className="shell-course">
          <button type="button" id="logo" title="Starry 星启首页" onClick={() => (window.location.hash = '#1')}>
            <img src={logoUrl} alt="Starry 星启" />
          </button>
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
        </div>
      </header>

      <main className="id-main">
        <div className="id-deco" aria-hidden="true">
          <span className="id-dots" />
          <Sparkle className="id-sp sp1" size={16} color="#9CD5F8" />
          <Sparkle className="id-sp sp2" size={11} color="#B5C8F5" />
          <Sparkle className="id-sp sp3" size={14} color="#C7B6F7" />
          <Sparkle className="id-sp sp4" size={18} color="#C2AEFA" />
          <Sparkle className="id-sp sp5" size={12} color="#9DDDF0" />
          <Sparkle className="id-sp sp6" size={13} color="#FFD35A" />
          <Sparkle className="id-sp sp7" size={11} color="#C4B4F5" />
        </div>

        <section className="id-stage" aria-labelledby="id-heading">
          <h1 id="id-heading" className="id-title">
            选择你的身份
          </h1>

          <div className="id-emblem-wrap" aria-hidden="true">
            <Sparkle className="id-emblem-star" size={18} color="#FFD255" />
            <svg className="id-emblem" viewBox="0 0 112 72">
              <defs>
                <linearGradient id="id-em-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#3B82E6" />
                  <stop offset=".55" stopColor="#5BBDF0" />
                  <stop offset="1" stopColor="#89DCF7" />
                </linearGradient>
              </defs>
              <path
                d="M12 36C24 34 32 23 39 10C43 3 50 3 54 10C60 22 68 29 77 25C86 21 94 21 101 28C105 32 105 40 101 44C94 51 86 51 77 47C68 43 60 50 54 62C50 69 43 69 39 62C32 49 24 38 12 36Z"
                fill="url(#id-em-grad)"
              />
              <ellipse cx="42" cy="36" rx="3.4" ry="7.2" fill="#FFFFFF" className="id-eye" />
              <ellipse cx="53" cy="36" rx="3.4" ry="7.2" fill="#FFFFFF" className="id-eye" />
            </svg>
            <Sparkle className="id-emblem-spark" size={14} color="#7CC9F8" />
            <span className="id-emblem-dot" />
          </div>

          <svg className="id-connectors" viewBox="0 0 944 82" aria-hidden="true">
            <path className="id-dash id-dash-l" d="M466 4 C450 48, 250 18, 228 74" fill="none" stroke="#85BFEA" strokeWidth="3.2" strokeLinecap="round" strokeDasharray="6 10" />
            <path className="id-dash id-dash-r" d="M478 4 C494 48, 694 18, 716 74" fill="none" stroke="#B6A5EA" strokeWidth="3.2" strokeLinecap="round" strokeDasharray="6 10" />
            <circle cx="228" cy="74" r="5" fill="#4E9CE4" />
            <circle cx="716" cy="74" r="5" fill="#8C7AD6" />
          </svg>

          <div className="id-cards">
            <article className="id-card id-card-student">
              <div className="id-card-copy">
                <h2>学生端</h2>
                <p>学习 AI 课程，动手做作品</p>
                <button
                  type="button"
                  className="v2-button v2-primary physical-control id-cta"
                  onClick={() => (window.location.hash = '#2')}
                >
                  <span className="physical-face">进入学生端</span>
                </button>
              </div>
              <StudentCardArt />
            </article>

            <article className="id-card id-card-teacher">
              <div className="id-card-copy">
                <h2>教师端</h2>
                <p>准备课程，带学生一起创作</p>
                <button
                  type="button"
                  className="v2-button v2-primary physical-control id-cta"
                  onClick={() => setDialog('teacher')}
                >
                  <span className="physical-face">进入教师端</span>
                </button>
              </div>
              <TeacherCardArt />
            </article>
          </div>
        </section>
      </main>

      <ModalDialog open={dialog === 'about'} title="关于星启" onClose={() => setDialog(null)}>
        <p>在星启，你可以和 AI 伙伴小蓝一起做网页、画画、做动画和编小游戏。</p>
        <p>从第一课开始，一步步点亮四项创作能力，开启全能自由创作模式。</p>
      </ModalDialog>
      <ModalDialog open={dialog === 'help'} title="帮助中心" onClose={() => setDialog(null)}>
        <p>点「进入学生端」开始体验。当前演示已完整开放学生端航线、第 1 课课堂、自由创作、学习成就与个人中心。</p>
      </ModalDialog>
      <ModalDialog
        open={dialog === 'teacher'}
        title="教师端准备中"
        onClose={() => setDialog(null)}
        actionLabel="先体验学生端"
        cancelLabel="留在本页"
        onAction={() => (window.location.hash = '#2')}
      >
        <p>教师端备课与班级管理功能即将开放，当前演示已开放完整学生端互动课程与作品创作体验。</p>
      </ModalDialog>
    </div>
  );
}
